import { vi, describe, it, expect, beforeEach } from 'vitest'
import { z } from 'zod'

const fetchMock = vi.fn()
const markSuspended = vi.fn()
const logWrite = vi.fn()
vi.mock('@/lib/beds24/tokenManager', () => ({ fetchWithTokenRefresh: (...args: unknown[]) => fetchMock(...args) }))
vi.mock('@/lib/beds24/creditGuard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/beds24/creditGuard')>()),
  markBeds24Suspended: (...args: unknown[]) => markSuspended(...args),
}))
vi.mock('@/lib/beds24/writeLog', () => ({ logBeds24Write: (...args: unknown[]) => logWrite(...args) }))

import { buildBeds24Url, callBeds24 } from './client'
import { getLastCreditSnapshot, recordCreditSnapshot, resetCreditSnapshot } from './credits'

const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

const ctx = { userId: 'user-1', tokens: { accessToken: 'a', refreshToken: 'r' }, source: 'test' }
const priceWrite = [{ roomId: 638851, calendar: [{ from: '2026-12-17', to: '2026-12-17', price1: 500 }] }]

beforeEach(() => {
  fetchMock.mockReset()
  markSuspended.mockReset().mockResolvedValue(undefined)
  logWrite.mockReset().mockResolvedValue(undefined)
  resetCreditSnapshot()
})

describe('buildBeds24Url', () => {
  it('skips empty values and repeats array values', () => {
    const url = new URL(buildBeds24Url('/bookings', { id: '5', roomId: undefined, propertyId: null, status: ['new', 'request'] }))
    expect(url.pathname).toBe('/v2/bookings')
    expect(url.searchParams.get('id')).toBe('5')
    expect(url.searchParams.has('roomId')).toBe(false)
    expect(url.searchParams.has('propertyId')).toBe(false)
    expect(url.searchParams.getAll('status')).toEqual(['new', 'request'])
  })
})

describe('callBeds24 — reads', () => {
  it('returns the body, passes the user tokens and does not log', async () => {
    fetchMock.mockResolvedValueOnce(reply({ success: true, data: [1] }, 200, { 'x-fivemincreditlimit-remaining': '80', 'x-requestcost': '1' }))
    const result = await callBeds24(ctx, { method: 'GET', path: '/inventory/rooms', query: { propertyId: '306559' } })
    expect(result).toMatchObject({ ok: true, status: 200, data: { data: [1] } })
    expect(result.ok && result.credits.remaining).toBe(80)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'GET', body: undefined })
    expect(fetchMock.mock.calls[0][2]).toEqual(ctx.tokens)
    expect(fetchMock.mock.calls[0][3]).toBe('user-1')
    expect(logWrite).not.toHaveBeenCalled()
  })

  it('still reads when the credit window is nearly used up', async () => {
    recordCreditSnapshot({ limit: 100, remaining: 2, resetsInSeconds: 200, requestCost: 1, observedAt: Date.now() }, 'user-1')
    fetchMock.mockResolvedValueOnce(reply({ data: [] }))
    expect((await callBeds24(ctx, { method: 'GET', path: '/bookings' })).ok).toBe(true)
  })

  it('reports a mismatch with the schema as a failure', async () => {
    fetchMock.mockResolvedValueOnce(reply({ data: 'nope' }))
    const result = await callBeds24(ctx, { method: 'GET', path: '/bookings', schema: z.object({ data: z.array(z.unknown()) }) })
    expect(result).toMatchObject({ ok: false, status: 200, error: expect.stringContaining('/bookings') })
  })

  it('reports a network error as status 0 without throwing', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNRESET'))
    const result = await callBeds24(ctx, { method: 'GET', path: '/bookings' })
    expect(result).toMatchObject({ ok: false, status: 0, refused: false, error: expect.stringContaining('ECONNRESET') })
  })

  it('reports an unreadable body as a failure', async () => {
    const response = reply({ data: [] })
    await response.text()
    fetchMock.mockResolvedValueOnce(response)
    expect(await callBeds24(ctx, { method: 'GET', path: '/bookings' })).toMatchObject({ ok: false, status: 200 })
  })
})

describe('callBeds24 — writes', () => {
  it('sends the body as JSON and logs the write with its payload and credits', async () => {
    fetchMock.mockResolvedValueOnce(reply([{ success: true }], 201, { 'x-fivemincreditlimit-remaining': '70', 'x-requestcost': '2' }))
    const result = await callBeds24(ctx, { method: 'POST', path: '/inventory/rooms/calendar', query: { propertyId: '306559' }, body: priceWrite })
    expect(result.ok).toBe(true)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(priceWrite)
    expect(logWrite).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-1', source: 'test', method: 'POST', path: '/inventory/rooms/calendar', httpStatus: 201, success: true, payload: priceWrite,
      credits: expect.objectContaining({ remaining: 70, requestCost: 2 }),
    }))
  })

  it('treats success:false inside a 2xx as a failure and logs it', async () => {
    fetchMock.mockResolvedValueOnce(reply([{ success: false, errors: [{ message: 'invalid roomId' }] }], 201))
    const result = await callBeds24(ctx, { method: 'POST', path: '/inventory/rooms/calendar', body: priceWrite })
    expect(result).toMatchObject({ ok: false, status: 201, error: 'invalid roomId', creditExhausted: false })
    expect(logWrite).toHaveBeenCalledWith(expect.objectContaining({ success: false, error: 'invalid roomId' }))
  })

  it('refuses before sending when the credit window is nearly used up, and logs the refusal', async () => {
    recordCreditSnapshot({ limit: 100, remaining: 3, resetsInSeconds: 120, requestCost: 1, observedAt: Date.now() }, 'user-1')
    const result = await callBeds24(ctx, { method: 'POST', path: '/inventory/rooms/calendar', body: priceWrite })
    expect(result).toMatchObject({ ok: false, status: 429, refused: true })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(logWrite).toHaveBeenCalledWith(expect.objectContaining({ httpStatus: null, success: false }))
  })

  it('tracks credits per account: one owner running low does not block another', async () => {
    recordCreditSnapshot({ limit: 100, remaining: 1, resetsInSeconds: 200, requestCost: 1, observedAt: Date.now() }, 'user-2')
    recordCreditSnapshot({ limit: 100, remaining: 1, resetsInSeconds: 200, requestCost: 1, observedAt: Date.now() })
    fetchMock.mockResolvedValueOnce(reply([{ success: true }], 201))
    expect((await callBeds24(ctx, { method: 'POST', path: '/inventory/rooms/calendar', body: priceWrite })).ok).toBe(true)
  })

  it('records the credits of a call under its own account', async () => {
    fetchMock.mockResolvedValueOnce(reply([{ success: true }], 201, { 'x-fivemincreditlimit-remaining': '4', 'x-fivemincreditlimit-resetsin': '100' }))
    await callBeds24(ctx, { method: 'POST', path: '/inventory/rooms/calendar', body: priceWrite })
    expect(getLastCreditSnapshot('user-1')?.remaining).toBe(4)
    expect(getLastCreditSnapshot()).toBeNull()
    expect(await callBeds24(ctx, { method: 'POST', path: '/inventory/rooms/calendar', body: priceWrite })).toMatchObject({ refused: true })
  })

  it('sends again once the credit window has reset', async () => {
    recordCreditSnapshot({ limit: 100, remaining: 3, resetsInSeconds: 60, requestCost: 1, observedAt: Date.now() - 61_000 }, 'user-1')
    fetchMock.mockResolvedValueOnce(reply([{ success: true }], 201))
    expect((await callBeds24(ctx, { method: 'POST', path: '/inventory/rooms/calendar', body: priceWrite })).ok).toBe(true)
  })

  it('marks the account suspended when Beds24 reports no credits', async () => {
    fetchMock.mockResolvedValueOnce(reply({ success: false, error: 'No API credits' }, 402))
    const result = await callBeds24(ctx, { method: 'POST', path: '/inventory/rooms/calendar', body: priceWrite })
    expect(result).toMatchObject({ ok: false, status: 402, creditExhausted: true })
    expect(markSuspended).toHaveBeenCalledWith('user-1', expect.stringContaining('No API credits'))
  })

  it('uses a custom logger and payload when given', async () => {
    const audit = vi.fn()
    fetchMock.mockResolvedValueOnce(reply({ success: true }))
    await callBeds24({ ...ctx, audit, logPayload: { redacted: true } }, { method: 'POST', path: '/properties', body: { secret: 1 } })
    expect(logWrite).not.toHaveBeenCalled()
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ payload: { redacted: true }, success: true }))
  })
})
