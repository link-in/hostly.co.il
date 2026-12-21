import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchBookedNights } from '@/lib/beds24/bookedNights'
import { fetchCalendarDays } from '@/lib/beds24/calendarApi'
import { callBeds24 } from '@/lib/beds24/client'
import { resolveBeds24Tokens } from '@/lib/onboarding/tokens'
import { loadBeds24Quote, OFFERS_PATH } from './beds24QuoteLoader'
import type { StayQuery } from './stay'

vi.mock('@/lib/beds24/bookedNights', () => ({ fetchBookedNights: vi.fn() }))
vi.mock('@/lib/beds24/calendarApi', () => ({ fetchCalendarDays: vi.fn() }))
vi.mock('@/lib/beds24/client', () => ({ callBeds24: vi.fn() }))
vi.mock('@/lib/onboarding/tokens', () => ({ resolveBeds24Tokens: vi.fn() }))

const stay: StayQuery = { checkIn: '2027-01-10', checkOut: '2027-01-12', adults: 3, children: 1 }
const request = { userId: 'user-1', propertyId: 'prop-1', roomId: '100', stay }
const calendarDays = [
  { date: '2027-01-10', roomId: '100', price: 700, prices: { 1: 700 }, numAvail: 1, minStay: 2 },
  { date: '2027-01-11', roomId: '100', price: 700, prices: { 1: 700 }, numAvail: 1, minStay: 2 },
]
const failure = (status: number) => ({ ok: false as const, status, error: 'x', body: null, creditExhausted: false, refused: false })
const offers = (price: number) => ({
  ok: true as const,
  status: 200,
  credits: {} as never,
  data: { data: [{ roomId: 100, offers: [{ offerId: 1, price, unitsAvailable: 1 }] }] },
})

describe('loadBeds24Quote', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(resolveBeds24Tokens).mockResolvedValue(undefined)
    vi.mocked(fetchCalendarDays).mockResolvedValue({ ok: true, days: calendarDays, raw: null })
    vi.mocked(fetchBookedNights).mockResolvedValue(new Set())
    vi.mocked(callBeds24).mockResolvedValue(offers(1800))
  })

  it('returns the Beds24 offer for the stay and the guests', async () => {
    const quote = await loadBeds24Quote(request)

    expect(quote).toMatchObject({ status: 'bookable', total: 1800, nightlyTotal: 1400, guestSupplement: 400 })
  })

  it('asks the calendar for the nights of the stay only: check-in to the last night', async () => {
    await loadBeds24Quote(request)

    expect(fetchCalendarDays).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', source: 'priceCheck.quote' }),
      { propertyId: 'prop-1', roomId: '100', startDate: '2027-01-10', endDate: '2027-01-11' },
    )
  })

  it('asks Beds24 for an offer with the real check-out day and the guests, read-only', async () => {
    await loadBeds24Quote(request)

    expect(callBeds24).toHaveBeenCalledTimes(1)
    expect(callBeds24).toHaveBeenCalledWith(expect.anything(), {
      method: 'GET',
      path: OFFERS_PATH,
      query: { propertyId: 'prop-1', roomId: '100', arrival: '2027-01-10', departure: '2027-01-12', numAdults: 3, numChildren: 1 },
    })
  })

  it("uses the user's own Beds24 tokens when the account has them", async () => {
    const tokens = { accessToken: 'a', refreshToken: 'r' }
    vi.mocked(resolveBeds24Tokens).mockResolvedValue(tokens)

    await loadBeds24Quote(request)

    expect(vi.mocked(fetchCalendarDays).mock.calls[0][0].tokens).toBe(tokens)
    expect(vi.mocked(callBeds24).mock.calls[0][0].tokens).toBe(tokens)
  })

  it('marks a booked night as closed and reports no price', async () => {
    vi.mocked(fetchBookedNights).mockResolvedValue(new Set(['2027-01-11']))
    vi.mocked(callBeds24).mockResolvedValue({ ...offers(0), data: { data: [{ roomId: 100 }] } })

    expect(await loadBeds24Quote(request)).toMatchObject({ status: 'closed', total: null })
  })

  it('ignores calendar days of another room', async () => {
    vi.mocked(fetchCalendarDays).mockResolvedValue({
      ok: true,
      raw: null,
      days: [...calendarDays, { date: '2027-01-10', roomId: '999', price: 5000, prices: { 1: 5000 }, numAvail: 0, minStay: 7 }],
    })

    const quote = await loadBeds24Quote(request)

    expect(quote.nights.map((night) => night.price)).toEqual([700, 700])
    expect(quote.status).toBe('bookable')
  })

  it('reports an error, not a price, when the calendar cannot be read', async () => {
    vi.mocked(fetchCalendarDays).mockResolvedValue(failure(500))

    const quote = await loadBeds24Quote(request)

    expect(quote).toMatchObject({ status: 'error', total: null })
    expect(quote.message).toContain('500')
    expect(callBeds24).not.toHaveBeenCalled()
  })

  it('reports an error, not "no offer", when the offer request fails', async () => {
    vi.mocked(callBeds24).mockResolvedValue(failure(429))

    expect(await loadBeds24Quote(request)).toMatchObject({ status: 'error', total: null })
  })
})
