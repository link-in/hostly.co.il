import { describe, it, expect } from 'vitest'
import { MAX_NIGHTLY_PRICE } from '@/lib/dashboard/bulkPrice'
import {
  MAX_CALENDAR_ENTRIES,
  MAX_MIN_STAY,
  MAX_ROOMS_PER_REQUEST,
  parseCalendarUpdateBody,
} from './calendarUpdate'

const day = { from: '2026-12-20', to: '2026-12-20' }

function expectRejected(body: unknown, messagePart?: string) {
  const result = parseCalendarUpdateBody(body)
  expect(result.ok).toBe(false)
  if (!result.ok && messagePart) expect(result.error).toContain(messagePart)
}

describe('parseCalendarUpdateBody — what the dashboard sends', () => {
  it('accepts a single-price update with a minimum stay', () => {
    const body = [{ roomId: 638851, calendar: [{ ...day, to: '2026-12-23', minStay: 1, price1: 500, numAvail: 1, override: 'none' }] }]

    expect(parseCalendarUpdateBody(body)).toEqual({
      ok: true,
      updates: [{ roomId: '638851', calendar: [{ from: '2026-12-20', to: '2026-12-23', minStay: 1, price1: 500, numAvail: 1, override: 'none' }] }],
    })
  })

  it('accepts a block, with and without the current price', () => {
    const body = [{ roomId: 638851, calendar: [{ ...day, numAvail: 0, override: 'blackout', price1: 590.5 }, { from: '2026-12-21', to: '2026-12-21', numAvail: 0, override: 'blackout' }] }]

    expect(parseCalendarUpdateBody(body).ok).toBe(true)
  })

  it('accepts an unblock', () => {
    expect(parseCalendarUpdateBody([{ roomId: '638851', calendar: [{ ...day, numAvail: 1, override: 'none' }] }]).ok).toBe(true)
  })

  it('accepts a monthly price update that touches only the price', () => {
    expect(parseCalendarUpdateBody([{ roomId: 638851, calendar: [{ from: '2026-12-01', to: '2026-12-31', price1: 700 }] }]).ok).toBe(true)
  })

  it('accepts an update without a room (the route uses the first room of the user)', () => {
    const result = parseCalendarUpdateBody([{ calendar: [{ ...day, price1: 500 }] }])

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.updates[0].roomId).toBeUndefined()
  })

  it('wraps a single room update in an array', () => {
    const result = parseCalendarUpdateBody({ roomId: 638851, calendar: [{ ...day, price1: 500 }] })

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.updates).toHaveLength(1)
  })
})

describe('parseCalendarUpdateBody — rejected input', () => {
  it.each([null, 'text', 42, [], [null], {}])('rejects the malformed body %j', (body) => {
    expectRejected(body)
  })

  it('rejects a field the dashboard never sends', () => {
    expectRejected([{ roomId: 638851, calendar: [{ ...day, price1: 500, price2: 1 }] }], 'price2')
  })

  it('rejects an attempt to choose the property', () => {
    expectRejected([{ roomId: 638851, propertyId: 111111, calendar: [{ ...day, price1: 500 }] }], 'propertyId')
  })

  it.each([0, -1, 1.5, 12.2, MAX_MIN_STAY + 1, '2', null])('rejects the minimum stay %j', (minStay) => {
    expectRejected([{ calendar: [{ ...day, minStay }] }])
  })

  it.each([0, -50, MAX_NIGHTLY_PRICE + 1, '500', Number.NaN, null])('rejects the price %j', (price1) => {
    expectRejected([{ calendar: [{ ...day, price1 }] }])
  })

  it.each([2, -1, 0.5, '1'])('rejects the availability %j', (numAvail) => {
    expectRejected([{ calendar: [{ ...day, numAvail }] }])
  })

  it('rejects an unknown override value', () => {
    expectRejected([{ calendar: [{ ...day, override: 'closed' }] }])
  })

  it.each(['2026-02-30', '2026-13-01', '20-12-2026', '2026-12-20T00:00:00Z', '', 20261220])('rejects the date %j', (from) => {
    expectRejected([{ calendar: [{ from, to: '2026-12-31', price1: 500 }] }])
  })

  it('rejects a range that ends before it starts', () => {
    expectRejected([{ calendar: [{ from: '2026-12-21', to: '2026-12-20', price1: 500 }] }], 'מאוחר')
  })

  it('rejects a range longer than two years', () => {
    expectRejected([{ calendar: [{ from: '2026-01-01', to: '2029-01-01', price1: 500 }] }], 'ארוך')
  })

  it('rejects an entry that changes nothing', () => {
    expectRejected([{ calendar: [day] }], 'בלי שום שינוי')
  })

  it('rejects an empty calendar', () => {
    expectRejected([{ roomId: 638851, calendar: [] }])
  })

  it.each(['abc', '638851:חדר', '', -5, 1.5])('rejects the room id %j', (roomId) => {
    expectRejected([{ roomId, calendar: [{ ...day, price1: 500 }] }])
  })

  it('rejects too many entries or rooms in one request', () => {
    const entry = { ...day, price1: 500 }
    expectRejected([{ calendar: Array.from({ length: MAX_CALENDAR_ENTRIES + 1 }, () => entry) }])
    expectRejected(Array.from({ length: MAX_ROOMS_PER_REQUEST + 1 }, () => ({ calendar: [entry] })))
  })
})
