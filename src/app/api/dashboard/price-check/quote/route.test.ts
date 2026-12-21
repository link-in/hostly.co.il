import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import { loadBeds24Quote } from '@/lib/priceCheck/beds24QuoteLoader'
import { GET } from './route'

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('@/lib/auth/authOptions', () => ({ authOptions: {} }))
vi.mock('@/lib/priceCheck/beds24QuoteLoader', () => ({ loadBeds24Quote: vi.fn() }))

const OWNER = { user: { id: 'user-1', propertyId: 'prop-1', roomId: '100,200' } }
const QUOTE = { status: 'bookable', total: 1400, nightlyTotal: 1400, guestSupplement: 0, nights: [], minStay: 2, message: null, checkedAt: 'now' }

const get = (query: string) => GET(new NextRequest(`http://localhost/api/dashboard/price-check/quote?${query}`))

describe('GET /api/dashboard/price-check/quote', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue(OWNER as never)
    vi.mocked(loadBeds24Quote).mockResolvedValue(QUOTE as never)
  })

  it('answers 401 without a session', async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)

    expect((await get('checkIn=2027-01-10&checkOut=2027-01-12')).status).toBe(401)
    expect(loadBeds24Quote).not.toHaveBeenCalled()
  })

  it('returns the Beds24 quote for the stay, with default guests', async () => {
    const res = await get('checkIn=2027-01-10&checkOut=2027-01-12')

    expect(await res.json()).toEqual(QUOTE)
    expect(loadBeds24Quote).toHaveBeenCalledWith({
      userId: 'user-1',
      propertyId: 'prop-1',
      roomId: '100',
      stay: { checkIn: '2027-01-10', checkOut: '2027-01-12', adults: 2, children: 0 },
    })
  })

  it('passes the guests and the chosen room', async () => {
    await get('checkIn=2027-01-10&checkOut=2027-01-12&adults=4&children=1&roomId=200')

    expect(loadBeds24Quote).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: '200', stay: expect.objectContaining({ adults: 4, children: 1 }) }),
    )
  })

  it('refuses a room that belongs to someone else', async () => {
    expect((await get('checkIn=2027-01-10&checkOut=2027-01-12&roomId=999')).status).toBe(403)
    expect(loadBeds24Quote).not.toHaveBeenCalled()
  })

  it.each([
    ['missing dates', ''],
    ['a check-out on the check-in day', 'checkIn=2027-01-10&checkOut=2027-01-10'],
    ['a broken date', 'checkIn=2027-01-10&checkOut=tomorrow'],
    ['guests that are not a number', 'checkIn=2027-01-10&checkOut=2027-01-12&adults=many'],
  ])('answers 400 for %s', async (_label, query) => {
    const res = await get(query)

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBeTruthy()
    expect(loadBeds24Quote).not.toHaveBeenCalled()
  })

  it('gives the demo account a sample quote without calling Beds24', async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: 'demo', isDemo: true } } as never)

    const res = await get('checkIn=2027-01-14&checkOut=2027-01-17')

    expect(await res.json()).toMatchObject({ status: 'bookable', total: 2500 })
    expect(loadBeds24Quote).not.toHaveBeenCalled()
  })
})
