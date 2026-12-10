import { describe, it, expect } from 'vitest'
import { mapBookingToReservation } from './beds24' // pragma: allowlist secret

describe('mapBookingToReservation phone & contact extraction', () => {
  it('extracts string phone correctly', () => {
    const res = mapBookingToReservation({
      id: 101,
      firstName: 'דן',
      phone: '054-1234567',
    })
    expect(res.phone).toBe('054-1234567')
  })

  it('extracts number phone/mobile and converts to string', () => {
    const res = mapBookingToReservation({
      id: 102,
      firstName: 'רונה',
      mobile: 521234567,
    })
    expect(res.phone).toBe('521234567')
  })

  it('extracts guestMobile if phone and mobile are absent', () => {
    const res = mapBookingToReservation({
      id: 103,
      firstName: 'איתי',
      guestMobile: '0509998877',
    })
    expect(res.phone).toBe('0509998877')
  })

  it('returns undefined when phone/mobile are empty strings', () => {
    const res = mapBookingToReservation({
      id: 104,
      firstName: 'Moran',
      lastName: 'Kogan',
      phone: '',
      mobile: '   ',
      channel: 'airbnb',
    })
    expect(res.phone).toBeUndefined()
  })

  it('generates channelUrl when airbnb apiReference is present', () => {
    const res = mapBookingToReservation({
      id: 96921388,
      firstName: 'Moran',
      lastName: 'Kogan',
      phone: '',
      channel: 'airbnb',
      apiReference: 'HMZNT3FWRS',
    })
    expect(res.channelUrl).toBe('https://www.airbnb.com/hosting/reservations/details/HMZNT3FWRS')
  })
})
