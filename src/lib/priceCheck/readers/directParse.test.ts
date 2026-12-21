import { describe, expect, it } from 'vitest'
import type { NightlyRate } from '@/lib/landingBuilder/availability/nightlyRates'
import type { StayQuery } from '../stay'
import { quoteDirectSite } from './directParse'

const stay: StayQuery = { checkIn: '2027-01-14', checkOut: '2027-01-17', adults: 1, children: 0 }
const night = (date: string, price: number, extra: Partial<NightlyRate> = {}): NightlyRate => ({
  date,
  price,
  available: true,
  minStay: 1,
  ...extra,
})
const nights = [night('2027-01-14', 900), night('2027-01-15', 900), night('2027-01-16', 700), night('2027-01-17', 700)]

describe('quoteDirectSite', () => {
  it('sums the nightly prices the site shows, check-out day excluded', () => {
    expect(quoteDirectSite(nights, stay)).toEqual({ status: 'read', total: 2500, priceText: null, message: null })
  })

  it('notes that the site does not charge by the number of guests', () => {
    const result = quoteDirectSite(nights, { ...stay, adults: 4 })
    expect(result.total).toBe(2500)
    expect(result.message).toContain('מספר האורחים')
  })

  it('is unavailable when a night of the stay is taken', () => {
    const taken = [nights[0], night('2027-01-15', 900, { available: false }), nights[2]]
    expect(quoteDirectSite(taken, stay)).toMatchObject({ status: 'unavailable', total: null })
  })

  it('is unavailable when a night is missing from the site data', () => {
    expect(quoteDirectSite(nights.slice(0, 2), stay)).toMatchObject({ status: 'unavailable', total: null })
  })

  it('is unavailable below the strictest minimum stay, and names it', () => {
    const strict = [nights[0], night('2027-01-15', 900, { minStay: 4 }), nights[2]]
    const result = quoteDirectSite(strict, stay)
    expect(result.status).toBe('unavailable')
    expect(result.message).toContain('4')
  })

  it.each([[null], [[]]])('fails when the site data did not load (%s)', (data) => {
    expect(quoteDirectSite(data, stay)).toMatchObject({ status: 'failed', total: null })
  })
})
