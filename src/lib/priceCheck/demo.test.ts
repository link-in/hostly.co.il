import { describe, expect, it } from 'vitest'
import { demoCalendar, demoQuote, demoReading } from './demo'
import type { StayQuery } from './stay'

const NOW = new Date(2026, 11, 21, 12)
// Thursday and Friday nights cost 900, the Saturday night 700.
const stay: StayQuery = { checkIn: '2027-01-14', checkOut: '2027-01-17', adults: 2, children: 0 }

describe('demo data', () => {
  it('offers a calendar that starts today', () => {
    const nights = demoCalendar(NOW)
    expect(nights[0]).toMatchObject({ date: '2026-12-21', price: 700, available: true, minStay: 1 })
    expect(nights.length).toBeGreaterThan(150)
  })

  it('prices a stay from its nights and adds the extra guests', () => {
    expect(demoQuote(stay, NOW)).toMatchObject({ status: 'bookable', total: 2500, guestSupplement: 0 })
    expect(demoQuote({ ...stay, adults: 3, children: 1 }, NOW)).toMatchObject({ total: 3100, guestSupplement: 600 })
  })

  it('keeps the weekend minimum stay', () => {
    expect(demoQuote({ ...stay, checkOut: '2027-01-15' }, NOW)).toMatchObject({ status: 'min_stay', total: null })
  })

  it('labels every reading as demo data and opens no page', () => {
    const reading = demoReading('airbnb', stay, NOW)
    expect(reading).toMatchObject({ channel: 'airbnb', status: 'read', source: 'demo', total: 2500, url: null })
    expect(reading.message).toContain('הדגמה')
  })

  it('shows a stay the demo would not sell as unavailable', () => {
    expect(demoReading('booking', { ...stay, checkOut: '2027-01-15' }, NOW)).toMatchObject({ status: 'unavailable', total: null })
  })
})
