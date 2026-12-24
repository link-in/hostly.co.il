/**
 * Sample data for the demo account. The demo never calls Beds24 and never
 * opens a booking site; every reading says so.
 */
import type { CalendarDay } from '@/lib/beds24/calendar'
import { addIsoDays, expandIsoDateRange, parseIsoDate, toIsoDate } from '@/lib/dates/isoDate'
import type { NightlyRate } from '@/lib/landingBuilder/availability/nightlyRates'
import { buildBeds24Quote } from './beds24Quote'
import { stayNights, type StayQuery } from './stay'
import type { Beds24Quote, ChannelId, ChannelReading } from './types'

const DEMO_HORIZON_DAYS = 180
const MIDWEEK_PRICE = 700
const WEEKEND_PRICE = 900
const EXTRA_GUEST_PER_NIGHT = 100
const INCLUDED_GUESTS = 2
const DEMO_MESSAGE = 'נתוני הדגמה. בחשבון ההדגמה האתרים אינם נקראים.'

/** Thursday and Friday nights are the weekend nights. */
const isWeekendNight = (iso: string): boolean => [4, 5].includes(parseIsoDate(iso)?.getDay() ?? 0)

const demoNight = (date: string): NightlyRate => ({
  date,
  price: isWeekendNight(date) ? WEEKEND_PRICE : MIDWEEK_PRICE,
  available: true,
  minStay: isWeekendNight(date) ? 2 : 1,
})

export function demoCalendar(today: Date = new Date()): NightlyRate[] {
  const from = toIsoDate(today)
  return expandIsoDateRange(from, addIsoDays(from, DEMO_HORIZON_DAYS) ?? from).map(demoNight)
}

function demoTotal(stay: StayQuery): number {
  const nights = stayNights(stay)
  const extraGuests = Math.max(0, stay.adults + stay.children - INCLUDED_GUESTS)
  return nights.reduce((sum, date) => sum + demoNight(date).price, 0) + extraGuests * EXTRA_GUEST_PER_NIGHT * nights.length
}

export function demoQuote(stay: StayQuery, now: Date = new Date()): Beds24Quote {
  const days: CalendarDay[] = stayNights(stay).map((date) => {
    const night = demoNight(date)
    return { date, roomId: null, price: night.price, prices: { 1: night.price }, numAvail: 1, minStay: night.minStay }
  })
  return buildBeds24Quote({ stay, days, bookedNights: new Set(), offerPrice: demoTotal(stay), now })
}

export function demoReading(channel: ChannelId, stay: StayQuery, now: Date = new Date()): ChannelReading {
  const quote = demoQuote(stay, now)
  const bookable = quote.status === 'bookable'
  return {
    channel,
    status: bookable ? 'read' : 'unavailable',
    source: 'demo',
    total: bookable ? quote.total : null,
    totalWithVat: null,
    extraCharges: null,
    priceText: null,
    extraText: null,
    offers: [],
    message: DEMO_MESSAGE,
    url: null,
    readAt: now.toISOString(),
    durationMs: 0,
  }
}
