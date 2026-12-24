import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import { readChannel } from '@/lib/priceCheck/readChannel'
import { POST } from './route'

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('@/lib/auth/authOptions', () => ({ authOptions: {} }))
vi.mock('@/lib/priceCheck/readChannel', () => ({ readChannel: vi.fn() }))

const OWNER = { user: { id: 'user-1', propertyId: 'prop-1', roomId: '100:Main,200:Second' } }
const STAY = { checkIn: '2027-01-10', checkOut: '2027-01-12', adults: 2, children: 0 }
const READING = {
  channel: 'airbnb',
  status: 'read',
  source: 'browser',
  total: 1400,
  totalWithVat: null,
  extraCharges: null,
  priceText: '1,400 ₪ סה"כ',
  extraText: null,
  offers: [],
  message: null,
  url: 'https://www.airbnb.com/rooms/1234567890',
  readAt: '2026-12-21T10:00:00.000Z',
  durationMs: 7000,
}

const post = (body: unknown) =>
  POST(
    new NextRequest('http://localhost/api/dashboard/price-check/read', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )

describe('POST /api/dashboard/price-check/read', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue(OWNER as never)
    vi.mocked(readChannel).mockResolvedValue(READING as never)
  })

  it('answers 401 without a session and reads nothing', async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)

    const res = await post({ ...STAY, channel: 'airbnb' })

    expect(res.status).toBe(401)
    expect(readChannel).not.toHaveBeenCalled()
  })

  it('reads the channel for the first room of the user', async () => {
    const res = await post({ ...STAY, channel: 'airbnb' })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(READING)
    expect(readChannel).toHaveBeenCalledWith({ userId: 'user-1', propertyId: 'prop-1', roomId: '100', channel: 'airbnb', stay: STAY })
  })

  it('reads for another room of the same user', async () => {
    await post({ ...STAY, channel: 'booking', roomId: '200' })

    expect(readChannel).toHaveBeenCalledWith(expect.objectContaining({ roomId: '200', channel: 'booking' }))
  })

  it('refuses a room that belongs to someone else', async () => {
    const res = await post({ ...STAY, channel: 'airbnb', roomId: '999' })

    expect(res.status).toBe(403)
    expect(readChannel).not.toHaveBeenCalled()
  })

  it('ignores an address sent by the client: the page is chosen on the server', async () => {
    await post({ ...STAY, channel: 'airbnb', url: 'http://169.254.169.254/', channels: { airbnb: 'http://internal/' } })

    const request = vi.mocked(readChannel).mock.calls[0][0]
    expect(Object.keys(request).sort()).toEqual(['channel', 'propertyId', 'roomId', 'stay', 'userId'])
    expect(JSON.stringify(request)).not.toContain('169.254')
  })

  it.each([
    ['an unknown channel', { ...STAY, channel: 'expedia' }],
    ['no channel', STAY],
    ['a check-out before the check-in', { ...STAY, checkOut: '2027-01-09', channel: 'airbnb' }],
    ['a date that does not exist', { ...STAY, checkIn: '2027-02-31', channel: 'airbnb' }],
    ['no adults', { ...STAY, adults: 0, channel: 'airbnb' }],
    ['a body that is not JSON', 'not json'],
  ])('answers 400 for %s', async (_label, body) => {
    const res = await post(body)

    expect(res.status).toBe(400)
    expect(readChannel).not.toHaveBeenCalled()
  })

  it('gives the demo account sample data without opening any site', async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: 'demo', isDemo: true, roomId: 'DEMO_ROOM' } } as never)

    const res = await post({ ...STAY, channel: 'airbnb' })
    const body = await res.json()

    expect(body).toMatchObject({ channel: 'airbnb', source: 'demo', url: null })
    expect(readChannel).not.toHaveBeenCalled()
  })

  it('answers 400 when the account has no room', async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: 'user-2', propertyId: 'prop-2', roomId: '' } } as never)

    expect((await post({ ...STAY, channel: 'airbnb' })).status).toBe(400)
    expect(readChannel).not.toHaveBeenCalled()
  })
})
