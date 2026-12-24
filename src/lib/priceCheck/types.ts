/**
 * The shapes the price-check routes return. The client validates every
 * response against these schemas.
 */
import { z } from 'zod'
import { nightlyRateSchema } from '@/lib/landingBuilder/availability/nightlyRates'

export const CHANNEL_IDS = ['airbnb', 'booking', 'direct'] as const
export const channelIdSchema = z.enum(CHANNEL_IDS)
export type ChannelId = z.infer<typeof channelIdSchema>

/**
 * What happened when the channel was read:
 * - `read`            the site showed a price for the stay
 * - `unavailable`     the site answered, and says the stay cannot be booked
 * - `blocked`         the site refused to serve the page to the reader
 * - `not_configured`  no listing link is saved for the channel
 * - `failed`          the page loaded but no trustworthy price was found
 */
export const channelReadStatusSchema = z.enum(['read', 'unavailable', 'blocked', 'not_configured', 'failed'])
export type ChannelReadStatus = z.infer<typeof channelReadStatusSchema>

/** `browser`: read from the rendered page. `site_data`: the answer of the live direct site. */
export const readingSourceSchema = z.enum(['browser', 'site_data', 'demo'])
export type ReadingSource = z.infer<typeof readingSourceSchema>

export const channelOfferSchema = z.object({ label: z.string(), price: z.number() })
export type ChannelOffer = z.infer<typeof channelOfferSchema>

export const channelReadingSchema = z.object({
  channel: channelIdSchema,
  status: channelReadStatusSchema,
  source: readingSourceSchema,
  /** The price the site shows for the whole stay, in ₪. Never computed by Hostly. */
  total: z.number().nullable(),
  /**
   * Set only when the site showed the price without VAT, as it does to visitors
   * from abroad: `total` plus VAT, worked out by Hostly for the comparison.
   */
  totalWithVat: z.number().nullable(),
  /** Taxes and charges the site lists on top of `total`, when it states an amount. */
  extraCharges: z.number().nullable(),
  /** The price text exactly as the site showed it. */
  priceText: z.string().nullable(),
  /** The site's note about taxes and charges. */
  extraText: z.string().nullable(),
  /** Every priced option the page listed (Booking can list several). */
  offers: z.array(channelOfferSchema),
  message: z.string().nullable(),
  /** The page that was read, for opening it by hand. */
  url: z.string().nullable(),
  readAt: z.string(),
  durationMs: z.number(),
})
export type ChannelReading = z.infer<typeof channelReadingSchema>

export const beds24QuoteStatusSchema = z.enum(['bookable', 'closed', 'min_stay', 'no_price', 'no_offer', 'error'])
export type Beds24QuoteStatus = z.infer<typeof beds24QuoteStatusSchema>

export const beds24NightSchema = z.object({
  date: z.string(),
  /** The nightly price in the Beds24 calendar (before guest supplements); null when not set. */
  price: z.number().nullable(),
  available: z.boolean(),
  minStay: z.number(),
})
export type Beds24Night = z.infer<typeof beds24NightSchema>

export const beds24QuoteSchema = z.object({
  status: beds24QuoteStatusSchema,
  /** What Beds24 itself charges for the stay and the guests. Null when it offers nothing. */
  total: z.number().nullable(),
  /** Sum of the calendar's nightly prices. */
  nightlyTotal: z.number().nullable(),
  /** `total` minus `nightlyTotal`: what the extra guests add. */
  guestSupplement: z.number().nullable(),
  nights: z.array(beds24NightSchema),
  /** The strictest minimum stay among the nights. */
  minStay: z.number(),
  message: z.string().nullable(),
  checkedAt: z.string(),
})
export type Beds24Quote = z.infer<typeof beds24QuoteSchema>

export const priceCheckCalendarSchema = z.object({ nights: z.array(nightlyRateSchema) })

export const channelSettingsSchema = z.object({
  urls: z.object({ airbnb: z.string(), booking: z.string(), direct: z.string() }),
  isAutoDetected: z.object({ airbnb: z.boolean(), booking: z.boolean(), direct: z.boolean() }),
  /** Which channels have a link the reader can use. */
  configured: z.object({ airbnb: z.boolean(), booking: z.boolean(), direct: z.boolean() }),
})
export type ChannelSettings = z.infer<typeof channelSettingsSchema>
