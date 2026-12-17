import { vi, describe, it, expect, beforeEach } from 'vitest'

const fetchMock = vi.fn()
vi.mock('@/lib/beds24/tokenManager', () => ({ fetchWithTokenRefresh: (...args: unknown[]) => fetchMock(...args) }))

import { bookedNightsFromBookings, fetchBookedNights } from './bookedNights'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('bookedNightsFromBookings', () => {
  it('marks the arrival night up to, but not including, the departure day', () => {
    const nights = bookedNightsFromBookings({ data: [{ arrival: '2026-12-17', departure: '2026-12-20', status: 'confirmed' }] })
    expect([...nights].sort()).toEqual(['2026-12-17', '2026-12-18', '2026-12-19'])
  })

  it('skips cancelled bookings, numeric or text', () => {
    const nights = bookedNightsFromBookings([
      { arrival: '2026-12-17', departure: '2026-12-18', status: 'cancelled' },
      { arrival: '2026-12-18', departure: '2026-12-19', status: 0 },
      { arrival: '2026-12-19', departure: '2026-12-20', status: 'new' },
    ])
    expect([...nights]).toEqual(['2026-12-19'])
  })

  it('ignores bookings without dates and unexpected shapes', () => {
    expect(bookedNightsFromBookings({ data: [{ status: 'confirmed' }, null, 'x'] }).size).toBe(0)
    expect(bookedNightsFromBookings({ error: 'nope' }).size).toBe(0)
  })

  it('reads timestamps by their date part', () => {
    expect([...bookedNightsFromBookings([{ arrival: '2026-12-17T14:00:00', departure: '2026-12-18T10:00:00' }])]).toEqual(['2026-12-17'])
  })
})

describe('fetchBookedNights', () => {
  const query = {
    baseUrl: 'https://beds24.test/v2',
    propertyId: '306559',
    roomId: '638851',
    startDate: '2026-12-01',
    endDate: '2027-12-01',
    tokens: { accessToken: 'a', refreshToken: 'r' },
    userId: 'user-1',
    logTag: '[test]',
  }

  beforeEach(() => {
    fetchMock.mockReset()
  })

  it('asks for every booking that overlaps the window', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: [] }))
    await fetchBookedNights(query)
    const url = new URL(fetchMock.mock.calls[0][0] as string)
    expect(url.pathname).toBe('/v2/bookings')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      propertyId: '306559', roomId: '638851', arrivalFrom: '2026-12-01', departureFrom: '2026-12-01', arrivalTo: '2027-12-01', departureTo: '2027-12-01',
    })
  })

  it('returns an empty set instead of throwing when Beds24 fails', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'x' }, 500))
    expect((await fetchBookedNights(query)).size).toBe(0)
    fetchMock.mockRejectedValueOnce(new Error('network'))
    expect((await fetchBookedNights(query)).size).toBe(0)
  })
})
