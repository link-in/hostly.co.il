/**
 * What each day of the stay picker shows. Pure, so the component only draws.
 */
import { isNightUnavailable, quoteStay, type NightlyRates } from '@/lib/landingBuilder/availability/nightlyRates'
import { rangeHasBlockedNight, type StayRange } from '@/lib/landingBuilder/dateRange'

export type DayRole = 'past' | 'check_in' | 'check_out' | 'in_stay' | 'preview' | 'idle'

export interface DaySelection {
  today: string
  range: StayRange
  /** The day under the pointer while only the check-in is chosen. */
  hovered: string | null
}

export function dayRole(iso: string, { today, range, hovered }: DaySelection): DayRole {
  if (iso < today) return 'past'
  if (iso === range.checkIn) return 'check_in'
  if (iso === range.checkOut) return 'check_out'
  if (!range.checkIn || iso < range.checkIn) return 'idle'
  if (range.checkOut) return iso < range.checkOut ? 'in_stay' : 'idle'
  return hovered !== null && iso <= hovered ? 'preview' : 'idle'
}

export interface DayFacts {
  /** Nightly price to print, or null when the night has none. */
  price: number | null
  /** The night cannot be booked: closed, taken, or not in the calendar. */
  closed: boolean
  /** Minimum stay when it is more than one night, otherwise null. */
  minStay: number | null
}

const NO_DATA: DayFacts = { price: null, closed: false, minStay: null }

export function dayFacts(rates: NightlyRates, iso: string): DayFacts {
  if (!rates) return NO_DATA
  const night = rates.get(iso)
  return {
    price: night && night.price > 0 ? Math.round(night.price) : null,
    closed: isNightUnavailable(rates, iso),
    minStay: night && night.minStay > 1 ? night.minStay : null,
  }
}

/** Only past days cannot start or end a check: a closed night is worth checking too. */
export const isPastDay = (today: string) => (iso: string): boolean => iso < today

export interface StayOutline {
  nights: number
  /** Sum of the nightly prices, or null when a night has no price. */
  nightlyTotal: number | null
  minStay: number
  belowMinStay: boolean
  hasClosedNight: boolean
}

/** What the calendar already knows about the chosen stay, before anything is read. */
export function outlineStay(rates: NightlyRates, range: StayRange): StayOutline | null {
  if (!range.checkIn || !range.checkOut) return null
  const quote = quoteStay(rates, range)
  return {
    nights: quote.nights,
    nightlyTotal: quote.total,
    minStay: quote.minStay,
    belowMinStay: !quote.meetsMinStay,
    hasClosedNight: rangeHasBlockedNight(range.checkIn, range.checkOut, (iso) => isNightUnavailable(rates, iso)),
  }
}
