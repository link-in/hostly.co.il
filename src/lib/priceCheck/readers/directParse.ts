/**
 * Turns what the live direct booking site answered into a reading. Nothing here
 * comes from Beds24 or from Hostly's own data: no usable answer, no price.
 */
import { z } from 'zod'
import {
  indexRates,
  isNightUnavailable,
  quoteStay,
  siteAvailabilityResponseSchema,
} from '@/lib/landingBuilder/availability/nightlyRates'
import { stayNights, type StayQuery } from '../stay'
import type { PublicResponse } from './publicRequest'
import type { SiteParse } from './siteParse'

const siteQuoteSchema = z.object({
  price: z.number().positive(),
  breakdown: z.object({ nights: z.number(), numAdult: z.number(), numChild: z.number() }).partial().optional(),
})
type SiteQuote = z.infer<typeof siteQuoteSchema>

const siteRefusalSchema = z.object({ error: z.string().min(1), code: z.string().optional() })

/** The answers that mean "this stay cannot be booked here", as opposed to a fault of the site. */
const REFUSAL_CODES = new Set(['min_stay', 'unavailable', 'no_price', 'invalid'])
const BLOCKING_STATUSES = new Set([401, 403, 429])
const MAX_MESSAGE_LENGTH = 160

const noPrice = (status: 'failed' | 'unavailable' | 'blocked', message: string): SiteParse => ({
  status,
  total: null,
  priceText: null,
  message,
})
const read = (total: number, message: string | null): SiteParse => ({ status: 'read', total, priceText: null, message })
const blocked = (status: number): SiteParse => noPrice('blocked', `האתר הישיר לא ענה לקורא האוטומטי (קוד ${status}).`)

function pricedAnotherStay({ breakdown }: SiteQuote, stay: StayQuery): boolean {
  if (!breakdown) return false
  const { nights = stayNights(stay).length, numAdult = stay.adults, numChild = stay.children } = breakdown
  return nights !== stayNights(stay).length || numAdult !== stay.adults || numChild !== stay.children
}

function parseRefusal(body: unknown): SiteParse {
  const refusal = siteRefusalSchema.safeParse(body)
  if (!refusal.success) return noPrice('failed', 'האתר הישיר לא החזיר מחיר לשהייה, ולכן אין מה להשוות.')
  const status = REFUSAL_CODES.has(refusal.data.code ?? '') ? 'unavailable' : 'failed'
  return noPrice(status, `האתר הישיר: ${refusal.data.error.slice(0, MAX_MESSAGE_LENGTH)}`)
}

/** The answer of the site's own price calculation, the one its booking window shows and charges by. */
export function parseSiteQuote({ status, body }: PublicResponse, stay: StayQuery): SiteParse {
  if (BLOCKING_STATUSES.has(status)) return blocked(status)
  const quote = siteQuoteSchema.safeParse(body)
  if (status !== 200 || !quote.success) return parseRefusal(body)
  if (pricedAnotherStay(quote.data, stay)) {
    return noPrice('failed', 'האתר הישיר חישב מחיר לשהייה אחרת מזו שנבדקה, ולכן המחיר לא נלקח.')
  }
  return read(quote.data.price, null)
}

/**
 * The nights a site built with Hostly serves to its visitors. Such a site has no
 * total of its own on the server: its page adds these nights up, as is done here
 * with the same function.
 */
export function parsePublishedNights({ status, body }: PublicResponse, stay: StayQuery): SiteParse {
  if (BLOCKING_STATUSES.has(status)) return blocked(status)
  const published = siteAvailabilityResponseSchema.safeParse(body)
  if (status !== 200 || !published.success || published.data.nights.length === 0) {
    return noPrice('failed', 'האתר הישיר לא החזיר מחירים, ולכן אין מה להשוות.')
  }

  const rates = indexRates(published.data.nights)
  if (stayNights(stay).some((night) => isNightUnavailable(rates, night))) {
    return noPrice('unavailable', 'האתר הישיר מציג לפחות לילה אחד בשהייה כלא זמין.')
  }
  const quote = quoteStay(rates, { checkIn: stay.checkIn, checkOut: stay.checkOut })
  if (!quote.meetsMinStay) return noPrice('unavailable', `האתר הישיר דורש מינימום ${quote.minStay} לילות בתאריכים האלה.`)
  if (quote.total === null) return noPrice('failed', 'לאתר הישיר חסר מחיר לאחד הלילות.')
  return read(quote.total, 'האתר הישיר מציג מחיר לפי לילות בלבד, ואינו מוסיף תשלום לפי מספר האורחים.')
}
