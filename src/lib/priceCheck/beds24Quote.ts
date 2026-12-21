/**
 * The price Beds24 itself gives for a stay.
 *
 * The total comes from Beds24's own offer for the dates and the guests, so it
 * already holds the extra-guest charges and every restriction. The nightly
 * rows come from the calendar and explain the total. Nothing is multiplied.
 */
import { z } from 'zod'
import { effectiveNumAvail, priceForGuests, type CalendarDay } from '@/lib/beds24/calendar'
import { stayNights, type StayQuery } from './stay'
import type { Beds24Night, Beds24Quote, Beds24QuoteStatus } from './types'

const offersResponseSchema = z.object({
  data: z
    .array(
      z.object({
        roomId: z.union([z.number(), z.string()]),
        offers: z
          .array(
            z.object({
              offerId: z.union([z.number(), z.string()]).optional(),
              price: z.number().nonnegative(),
              unitsAvailable: z.number().optional(),
            }),
          )
          .optional(),
      }),
    )
    .default([]),
})

/** The lowest price Beds24 offers for the room, or null when it offers nothing for the stay. */
export function offerPriceFromResponse(json: unknown, roomId: string): number | null {
  const parsed = offersResponseSchema.safeParse(json)
  if (!parsed.success) return null
  const room = parsed.data.data.find((entry) => String(entry.roomId) === roomId)
  const prices = (room?.offers ?? [])
    .filter((offer) => (offer.unitsAvailable ?? 1) > 0 && offer.price > 0)
    .map((offer) => offer.price)
  return prices.length > 0 ? Math.min(...prices) : null
}

/** One row per night of the stay. A night the calendar does not hold is closed and unpriced. */
export function buildQuoteNights(
  stay: StayQuery,
  days: readonly CalendarDay[],
  bookedNights: ReadonlySet<string>,
): Beds24Night[] {
  const byDate = new Map(days.map((day) => [day.date, day]))
  return stayNights(stay).map((date) => {
    const day = byDate.get(date)
    return {
      date,
      price: day ? (priceForGuests(day, 1) ?? null) : null,
      available: day !== undefined && effectiveNumAvail(day) > 0 && !bookedNights.has(date),
      // Rooms use Beds24's `stayThrough` rule: every night must meet its own minimum.
      minStay: Math.max(1, Math.round(day?.minStay ?? 1)),
    }
  })
}

const sumOrNull = (prices: readonly (number | null)[]): number | null =>
  prices.length > 0 && prices.every((price) => price !== null)
    ? prices.reduce<number>((sum, price) => sum + (price ?? 0), 0)
    : null

function quoteStatus(nights: readonly Beds24Night[], minStay: number, offerPrice: number | null): Beds24QuoteStatus {
  if (nights.some((night) => !night.available)) return 'closed'
  if (nights.length < minStay) return 'min_stay'
  if (offerPrice !== null) return 'bookable'
  if (nights.some((night) => night.price === null)) return 'no_price'
  return 'no_offer'
}

const STATUS_MESSAGES: Record<Exclude<Beds24QuoteStatus, 'bookable' | 'min_stay' | 'error'>, string> = {
  closed: 'לפחות לילה אחד בשהייה סגור או תפוס ב-Beds24.',
  no_price: 'לפחות ללילה אחד בשהייה לא הוגדר מחיר ב-Beds24.',
  no_offer: 'Beds24 לא מציע מחיר לשהייה הזאת. ייתכן שמספר האורחים חורג מהתפוסה של היחידה.',
}

function quoteMessage(status: Beds24QuoteStatus, minStay: number): string | null {
  if (status === 'bookable' || status === 'error') return null
  return status === 'min_stay' ? `מינימום השהייה בתאריכים האלה הוא ${minStay} לילות.` : STATUS_MESSAGES[status]
}

export interface Beds24QuoteInput {
  stay: StayQuery
  days: readonly CalendarDay[]
  bookedNights: ReadonlySet<string>
  offerPrice: number | null
  now?: Date
}

export function buildBeds24Quote({ stay, days, bookedNights, offerPrice, now = new Date() }: Beds24QuoteInput): Beds24Quote {
  const nights = buildQuoteNights(stay, days, bookedNights)
  const minStay = nights.reduce((strictest, night) => Math.max(strictest, night.minStay), 1)
  const status = quoteStatus(nights, minStay, offerPrice)
  const total = status === 'bookable' ? offerPrice : null
  const nightlyTotal = sumOrNull(nights.map((night) => night.price))

  return {
    status,
    total,
    nightlyTotal,
    guestSupplement: total !== null && nightlyTotal !== null ? total - nightlyTotal : null,
    nights,
    minStay,
    message: quoteMessage(status, minStay),
    checkedAt: now.toISOString(),
  }
}

export function failedBeds24Quote(message: string, now: Date = new Date()): Beds24Quote {
  return {
    status: 'error',
    total: null,
    nightlyTotal: null,
    guestSupplement: null,
    nights: [],
    minStay: 1,
    message,
    checkedAt: now.toISOString(),
  }
}
