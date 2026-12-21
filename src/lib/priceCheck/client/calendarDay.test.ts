import { describe, expect, it } from 'vitest'
import { indexRates, type NightlyRate } from '@/lib/landingBuilder/availability/nightlyRates'
import { selectStayDate } from '@/lib/landingBuilder/dateRange'
import { dayFacts, dayRole, isPastDay, outlineStay } from './calendarDay'

const TODAY = '2026-12-21'
const night = (date: string, price: number, extra: Partial<NightlyRate> = {}): NightlyRate => ({ date, price, available: true, minStay: 1, ...extra })
const rates = indexRates([
  night('2027-01-13', 700),
  night('2027-01-14', 900, { minStay: 2 }),
  night('2027-01-15', 900, { minStay: 2 }),
  night('2027-01-16', 700, { available: false }),
  night('2027-01-17', 0),
])

describe('dayRole', () => {
  const chosen = { today: TODAY, range: { checkIn: '2027-01-10', checkOut: '2027-01-13' }, hovered: null }

  it.each([
    ['2026-12-20', 'past'],
    ['2026-12-21', 'idle'],
    ['2027-01-10', 'check_in'],
    ['2027-01-11', 'in_stay'],
    ['2027-01-12', 'in_stay'],
    ['2027-01-13', 'check_out'],
    ['2027-01-14', 'idle'],
    ['2027-01-09', 'idle'],
  ])('%s is %s', (iso, role) => {
    expect(dayRole(iso, chosen)).toBe(role)
  })

  it('previews the stay up to the hovered day while only the check-in is chosen', () => {
    const picking = { today: TODAY, range: { checkIn: '2027-01-10', checkOut: null }, hovered: '2027-01-12' }
    expect(dayRole('2027-01-11', picking)).toBe('preview')
    expect(dayRole('2027-01-12', picking)).toBe('preview')
    expect(dayRole('2027-01-13', picking)).toBe('idle')
    expect(dayRole('2027-01-09', picking)).toBe('idle')
  })

  it('previews nothing when the pointer is before the check-in', () => {
    const picking = { today: TODAY, range: { checkIn: '2027-01-10', checkOut: null }, hovered: '2027-01-05' }
    expect(dayRole('2027-01-11', picking)).toBe('idle')
  })

  it('marks nothing before a check-in is chosen', () => {
    expect(dayRole('2027-01-11', { today: TODAY, range: { checkIn: null, checkOut: null }, hovered: '2027-01-12' })).toBe('idle')
  })
})

describe('dayFacts', () => {
  it('gives the price and hides a one-night minimum', () => {
    expect(dayFacts(rates, '2027-01-13')).toEqual({ price: 700, closed: false, minStay: null })
  })

  it('gives the minimum stay when it is more than a night', () => {
    expect(dayFacts(rates, '2027-01-14')).toEqual({ price: 900, closed: false, minStay: 2 })
  })

  it('marks a taken night as closed', () => {
    expect(dayFacts(rates, '2027-01-16').closed).toBe(true)
  })

  it('marks a night outside the calendar as closed, with no price', () => {
    expect(dayFacts(rates, '2028-06-01')).toEqual({ price: null, closed: true, minStay: null })
  })

  it('shows no price for a night priced at zero', () => {
    expect(dayFacts(rates, '2027-01-17').price).toBeNull()
  })

  it('claims nothing while the calendar has not loaded', () => {
    expect(dayFacts(null, '2027-01-14')).toEqual({ price: null, closed: false, minStay: null })
  })
})

describe('choosing dates', () => {
  const blocked = isPastDay(TODAY)

  it('lets a closed night be chosen, so the owner can check that the sites refuse it too', () => {
    const start = selectStayDate({ checkIn: null, checkOut: null }, '2027-01-15', blocked)
    expect(selectStayDate(start, '2027-01-17', blocked)).toEqual({ checkIn: '2027-01-15', checkOut: '2027-01-17' })
  })

  it('does not let a past day be chosen', () => {
    expect(selectStayDate({ checkIn: null, checkOut: null }, '2026-12-20', blocked)).toEqual({ checkIn: null, checkOut: null })
  })

  it('accepts today', () => {
    expect(selectStayDate({ checkIn: null, checkOut: null }, TODAY, blocked).checkIn).toBe(TODAY)
  })
})

describe('outlineStay', () => {
  it('is empty until both dates are chosen', () => {
    expect(outlineStay(rates, { checkIn: '2027-01-13', checkOut: null })).toBeNull()
  })

  it('sums the nights and flags a stay below the strictest minimum', () => {
    expect(outlineStay(rates, { checkIn: '2027-01-13', checkOut: '2027-01-14' })).toEqual({
      nights: 1,
      nightlyTotal: 700,
      minStay: 1,
      belowMinStay: false,
      hasClosedNight: false,
    })
    expect(outlineStay(rates, { checkIn: '2027-01-14', checkOut: '2027-01-15' })).toMatchObject({ nights: 1, minStay: 2, belowMinStay: true })
  })

  it('flags a closed night inside the stay, but not on the check-out day', () => {
    expect(outlineStay(rates, { checkIn: '2027-01-15', checkOut: '2027-01-17' })?.hasClosedNight).toBe(true)
    expect(outlineStay(rates, { checkIn: '2027-01-14', checkOut: '2027-01-16' })?.hasClosedNight).toBe(false)
  })

  it('still counts the nights when the calendar has not loaded', () => {
    expect(outlineStay(null, { checkIn: '2027-01-13', checkOut: '2027-01-16' })).toMatchObject({ nights: 3, nightlyTotal: null, hasClosedNight: false })
  })
})
