import { describe, expect, it } from 'vitest'
import type { CalendarDay } from '@/lib/beds24/calendar'
import { buildBeds24Quote, failedBeds24Quote, offerPriceFromResponse } from './beds24Quote'
import type { StayQuery } from './stay'

const NOW = new Date('2026-12-21T10:00:00.000Z')
const stay: StayQuery = { checkIn: '2027-01-14', checkOut: '2027-01-17', adults: 2, children: 0 }

const day = (date: string, price: number | undefined, extra: Partial<CalendarDay> = {}): CalendarDay => ({
  date,
  roomId: '100',
  price,
  prices: price === undefined ? {} : { 1: price },
  numAvail: 1,
  minStay: 2,
  ...extra,
})

const days = [day('2027-01-14', 900), day('2027-01-15', 900), day('2027-01-16', 700)]
const quote = (overrides: Partial<Parameters<typeof buildBeds24Quote>[0]> = {}) =>
  buildBeds24Quote({ stay, days, bookedNights: new Set(), offerPrice: 2500, now: NOW, ...overrides })

describe('offerPriceFromResponse', () => {
  it('reads the price Beds24 offers for the room', () => {
    const json = { data: [{ roomId: 100, propertyId: 1, offers: [{ offerId: 1, price: 1400, unitsAvailable: 1 }] }] }
    expect(offerPriceFromResponse(json, '100')).toBe(1400)
  })

  it('takes the lowest of several offers that still have units', () => {
    const json = {
      data: [
        {
          roomId: '100',
          offers: [
            { offerId: 1, price: 1600, unitsAvailable: 1 },
            { offerId: 2, price: 1500, unitsAvailable: 1 },
            { offerId: 3, price: 900, unitsAvailable: 0 },
          ],
        },
      ],
    }
    expect(offerPriceFromResponse(json, '100')).toBe(1500)
  })

  it.each([
    ['a room without offers (the stay is not sold)', { data: [{ roomId: 100, propertyId: 1 }] }],
    ['another room', { data: [{ roomId: 200, offers: [{ price: 1400 }] }] }],
    ['an empty answer', { data: [] }],
    ['an unexpected body', 'Could not process request'],
    ['nothing', null],
  ])('returns null for %s', (_label, json) => {
    expect(offerPriceFromResponse(json, '100')).toBeNull()
  })
})

describe('buildBeds24Quote', () => {
  it('takes the total from the Beds24 offer and lists the nights that explain it', () => {
    const result = quote()
    expect(result.status).toBe('bookable')
    expect(result.total).toBe(2500)
    expect(result.nightlyTotal).toBe(2500)
    expect(result.guestSupplement).toBe(0)
    expect(result.nights.map((night) => night.price)).toEqual([900, 900, 700])
    expect(result.message).toBeNull()
    expect(result.checkedAt).toBe(NOW.toISOString())
  })

  it('shows what extra guests add, without multiplying anything', () => {
    const result = quote({ stay: { ...stay, adults: 3 }, offerPrice: 2800 })
    expect(result.total).toBe(2800)
    expect(result.nightlyTotal).toBe(2500)
    expect(result.guestSupplement).toBe(300)
  })

  it('prices every length of stay correctly (the old page was right only for two equal nights)', () => {
    const oneNight = buildBeds24Quote({
      stay: { ...stay, checkIn: '2027-01-16', checkOut: '2027-01-17' },
      days: [day('2027-01-16', 700, { minStay: 1 })],
      bookedNights: new Set(),
      offerPrice: 700,
      now: NOW,
    })
    expect(oneNight.nights).toHaveLength(1)
    expect(oneNight.total).toBe(700)
  })

  it('is closed when a night is booked', () => {
    const result = quote({ bookedNights: new Set(['2027-01-15']), offerPrice: null })
    expect(result.status).toBe('closed')
    expect(result.total).toBeNull()
    expect(result.nights[1].available).toBe(false)
  })

  it('is closed when a night has no units or is blacked out', () => {
    expect(quote({ days: [days[0], day('2027-01-15', 900, { numAvail: 0 }), days[2]], offerPrice: null }).status).toBe('closed')
    expect(quote({ days: [days[0], day('2027-01-15', 900, { override: 'blackout' }), days[2]], offerPrice: null }).status).toBe('closed')
  })

  it('is closed when the calendar does not hold one of the nights', () => {
    const result = quote({ days: days.slice(0, 2), offerPrice: null })
    expect(result.status).toBe('closed')
    expect(result.nights[2]).toEqual({ date: '2027-01-16', price: null, available: false, minStay: 1 })
  })

  it('never reports a price for a closed stay, even if an offer price was passed', () => {
    expect(quote({ bookedNights: new Set(['2027-01-14']) }).total).toBeNull()
  })

  it('applies the strictest minimum stay of the nights', () => {
    const result = buildBeds24Quote({
      stay: { ...stay, checkIn: '2027-01-13', checkOut: '2027-01-15' },
      days: [day('2027-01-13', 700, { minStay: 1 }), day('2027-01-14', 900, { minStay: 3 })],
      bookedNights: new Set(),
      offerPrice: null,
      now: NOW,
    })
    expect(result.status).toBe('min_stay')
    expect(result.minStay).toBe(3)
    expect(result.message).toContain('3')
  })

  it('reads a missing minimum stay as one night', () => {
    const result = buildBeds24Quote({
      stay: { ...stay, checkIn: '2027-01-16', checkOut: '2027-01-17' },
      days: [day('2027-01-16', 700, { minStay: undefined })],
      bookedNights: new Set(),
      offerPrice: 700,
      now: NOW,
    })
    expect(result.status).toBe('bookable')
    expect(result.minStay).toBe(1)
  })

  it('reports a night without a price', () => {
    const result = quote({ days: [days[0], day('2027-01-15', undefined), days[2]], offerPrice: null })
    expect(result.status).toBe('no_price')
    expect(result.nightlyTotal).toBeNull()
  })

  it('reports when Beds24 offers nothing although the calendar looks open', () => {
    const result = quote({ offerPrice: null })
    expect(result.status).toBe('no_offer')
    expect(result.total).toBeNull()
    expect(result.message).toBeTruthy()
  })
})

describe('failedBeds24Quote', () => {
  it('carries the message and no numbers', () => {
    expect(failedBeds24Quote('שגיאה', NOW)).toMatchObject({ status: 'error', total: null, nights: [], message: 'שגיאה' })
  })
})
