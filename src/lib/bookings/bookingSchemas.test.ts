import { describe, it, expect } from 'vitest'
import {
  MAX_BOOKINGS_PER_REQUEST,
  parseCancelBookingBody,
  parseCreateBookingBody,
  parseUpdateBookingBody,
} from './bookingSchemas'

/** ההזמנה שהטופס בלוח הבקרה שולח ביצירה. */
const dashboardBooking = {
  arrival: '2027-01-10',
  departure: '2027-01-12',
  firstName: 'דנה',
  lastName: 'כהן',
  status: 'confirmed',
  notes: 'הגעה מאוחרת',
  numAdult: 2,
  numChild: 1,
  mobile: '0501234567',
  email: 'guest@example.com',
  cleaningCost: 200,
  hasCleaning: true,
  cleanerName: 'מרים',
  invoice: [{ description: 'Total Room Price', amount: 1500, qty: 1, type: 'item' }],
}

describe('parseCreateBookingBody', () => {
  it('accepts the envelope the dashboard sends', () => {
    const parsed = parseCreateBookingBody({ bookings: [dashboardBooking], sendWhatsApp: false, roomId: '638851' })
    expect(parsed).toEqual({ ok: true, value: { bookings: [dashboardBooking], sendWhatsApp: false, roomId: '638851' } })
  })

  it('defaults sendWhatsApp to true', () => {
    const parsed = parseCreateBookingBody({ bookings: [dashboardBooking] })
    expect(parsed.ok && parsed.value.sendWhatsApp).toBe(true)
  })

  it('accepts the old formats: one booking or an array', () => {
    expect(parseCreateBookingBody(dashboardBooking)).toMatchObject({ ok: true, value: { bookings: [dashboardBooking] } })
    expect(parseCreateBookingBody([dashboardBooking])).toMatchObject({ ok: true, value: { bookings: [dashboardBooking] } })
  })

  it('names the unknown field', () => {
    const parsed = parseCreateBookingBody({ bookings: [{ ...dashboardBooking, roomId: 1 }] })
    expect(parsed).toEqual({ ok: false, error: expect.stringContaining('שדה לא מורשה: roomId') })
  })

  it('rejects an unknown field on the envelope', () => {
    expect(parseCreateBookingBody({ bookings: [dashboardBooking], propertyId: '1' }).ok).toBe(false)
  })

  it.each([
    ['missing arrival', { departure: '2027-01-12' }],
    ['a same-day stay', { arrival: '2027-01-12', departure: '2027-01-12' }],
    ['a bad date format', { arrival: '10/01/2027', departure: '2027-01-12' }],
    ['zero adults', { arrival: '2027-01-10', departure: '2027-01-12', numAdult: 0 }],
    ['fractional guests', { arrival: '2027-01-10', departure: '2027-01-12', numChild: 1.5 }],
    ['an unknown status', { arrival: '2027-01-10', departure: '2027-01-12', status: 'paid' }],
    ['a string cleaning cost', { arrival: '2027-01-10', departure: '2027-01-12', cleaningCost: '200' }],
    ['an unknown invoice field', { arrival: '2027-01-10', departure: '2027-01-12', invoice: [{ amount: 1, vat: 17 }] }],
  ])('rejects %s', (_case, booking) => {
    expect(parseCreateBookingBody({ bookings: [booking] }).ok).toBe(false)
  })

  it('caps the number of bookings in one request', () => {
    const bookings = Array.from({ length: MAX_BOOKINGS_PER_REQUEST + 1 }, () => dashboardBooking)
    expect(parseCreateBookingBody({ bookings }).ok).toBe(false)
  })
})

describe('parseUpdateBookingBody', () => {
  it('accepts the direct-booking edit the dashboard sends', () => {
    const body = {
      bookingId: 94497983,
      propertyId: 306559,
      roomId: 638851,
      arrival: '2027-01-10',
      departure: '2027-01-12',
      firstName: 'דנה',
      lastName: 'כהן',
      numAdult: 2,
      numChild: 0,
      mobile: '0501234567',
      price: 1500,
      cleaningCost: 0,
      hasCleaning: false,
    }
    expect(parseUpdateBookingBody(body)).toMatchObject({ ok: true, value: { bookingId: '94497983', price: 1500 } })
  })

  it('accepts the channel-booking edit, including the isChannelBooking marker and a missing room', () => {
    const body = { bookingId: '94497983', propertyId: null, roomId: null, phone: '0501234567', isChannelBooking: true }
    expect(parseUpdateBookingBody(body).ok).toBe(true)
  })

  it.each(['confirmed', 'cancelled'])('accepts the approve/decline status %s', (status) => {
    expect(parseUpdateBookingBody({ bookingId: '1', status }).ok).toBe(true)
  })

  it.each([
    ['a missing booking id', { notes: 'x' }],
    ['a non-numeric booking id', { bookingId: 'res_1002' }],
    ['departure before arrival', { bookingId: '1', arrival: '2027-01-12', departure: '2027-01-10' }],
    ['a NaN price', { bookingId: '1', price: Number.NaN }],
    ['an unknown field', { bookingId: '1', invoice: [] }],
  ])('rejects %s', (_case, body) => {
    expect(parseUpdateBookingBody(body).ok).toBe(false)
  })
})

describe('parseCancelBookingBody', () => {
  it('accepts what the dashboard sends on cancel', () => {
    const body = {
      bookingId: 94497983,
      source: 'airbnb',
      propertyId: '306559',
      roomId: '638851:נוף,672381:גן',
      arrival: '2027-01-10',
      departure: '2027-01-12',
      guestName: 'דנה כהן',
      guestPhone: null,
    }
    expect(parseCancelBookingBody(body)).toMatchObject({ ok: true, value: { bookingId: '94497983' } })
  })

  it('rejects an unknown field', () => {
    expect(parseCancelBookingBody({ bookingId: '1', status: 'black' }).ok).toBe(false)
  })
})
