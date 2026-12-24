/**
 * Which page the reader opens on each channel.
 *
 * A saved link is never opened as it is. It is parsed into a listing
 * identifier, and the address is rebuilt here on the channel's own host, so the
 * reader can only ever reach a listing page on airbnb.com or booking.com.
 */
import { z } from 'zod'
import { buildSiteHost, validateSiteAddress } from '@/lib/landingBuilder/siteAddress'
import type { StayQuery } from './stay'

const AIRBNB_HOST = /(^|\.)airbnb\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/
const BOOKING_HOSTS = new Set(['booking.com', 'www.booking.com', 'm.booking.com'])
const LISTING_ID = /^\d{5,25}$/
/** `/hotel/il/some-place.html`, with an optional language part such as `.he` or `.en-gb`. */
const BOOKING_PATH = /^\/hotel\/([a-z]{2})\/([a-z0-9][a-z0-9-]{1,120})(?:\.[a-z]{2}(?:-[a-z]{2})?)?\.html$/

/** Booking asks for the age of every child; the checker has no ages, so one age is used for all. */
export const ASSUMED_CHILD_AGE = 8

function parseHttpsUrl(input: string): URL | null {
  try {
    const url = new URL(input.trim())
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

/** The listing id from a bare id or from a link to an Airbnb `rooms/<id>` page. */
export function parseAirbnbListingId(input: string | null | undefined): string | null {
  const value = (input ?? '').trim()
  if (LISTING_ID.test(value)) return value
  const url = parseHttpsUrl(value)
  if (!url || !AIRBNB_HOST.test(url.hostname.toLowerCase())) return null
  return /^\/rooms\/(\d{5,25})(?:\/|$)/.exec(url.pathname)?.[1] ?? null
}

export interface BookingTarget {
  country: string
  slug: string
}

/** The property from a `booking.com/hotel/<country>/<name>.html` link. */
export function parseBookingTarget(input: string | null | undefined): BookingTarget | null {
  const url = parseHttpsUrl(input ?? '')
  if (!url || !BOOKING_HOSTS.has(url.hostname.toLowerCase())) return null
  const match = BOOKING_PATH.exec(url.pathname.toLowerCase())
  return match ? { country: match[1], slug: match[2] } : null
}

/** The link as it is stored: no query string, so no session or tracking parameters are kept. */
export function canonicalBookingUrl(target: BookingTarget): string {
  return `https://www.booking.com/hotel/${target.country}/${target.slug}.html`
}

export function buildAirbnbStayUrl(listingId: string, stay: StayQuery): string {
  const url = new URL(`https://www.airbnb.com/rooms/${listingId}`)
  url.searchParams.set('check_in', stay.checkIn)
  url.searchParams.set('check_out', stay.checkOut)
  url.searchParams.set('adults', String(stay.adults))
  if (stay.children > 0) url.searchParams.set('children', String(stay.children))
  url.searchParams.set('currency', 'ILS')
  return url.toString()
}

export function buildBookingStayUrl(target: BookingTarget, stay: StayQuery): string {
  const url = new URL(`https://www.booking.com/hotel/${target.country}/${target.slug}.he.html`)
  url.searchParams.set('checkin', stay.checkIn)
  url.searchParams.set('checkout', stay.checkOut)
  url.searchParams.set('group_adults', String(stay.adults))
  url.searchParams.set('group_children', String(stay.children))
  for (let child = 0; child < stay.children; child++) url.searchParams.append('age', String(ASSUMED_CHILD_AGE))
  url.searchParams.set('no_rooms', '1')
  url.searchParams.set('selected_currency', 'ILS')
  return url.toString()
}

const DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/

/**
 * The direct site's address. The server asks this site for its price, so only a
 * domain name over https is accepted; `readers/publicRequest.ts` checks where it leads.
 */
export function buildDirectSiteUrl(input: string | null | undefined): string | null {
  const value = (input ?? '').trim().toLowerCase()
  if (!value) return null
  if (validateSiteAddress(value) === null) return `https://${buildSiteHost(value)}`
  if (DOMAIN.test(value)) return `https://${value}`
  const url = parseHttpsUrl(value)
  return url && DOMAIN.test(url.hostname) ? `https://${url.hostname}${url.pathname === '/' ? '' : url.pathname}` : null
}

const optionalLink = (isValid: (value: string) => boolean, message: string) =>
  z
    .string()
    .trim()
    .max(500)
    .default('')
    .refine((value) => value === '' || isValid(value), message)

/** What the dashboard may save as channel links. Empty clears the link. */
export const channelLinksSchema = z.object({
  airbnb: optionalLink(
    (value) => parseAirbnbListingId(value) !== null,
    'קישור Airbnb לא תקין. יש להדביק את כתובת עמוד הנכס או את מספר המודעה.',
  ),
  booking: optionalLink(
    (value) => parseBookingTarget(value) !== null,
    'קישור Booking לא תקין. יש להדביק את הכתובת המלאה של עמוד הנכס באתר.',
  ),
  direct: optionalLink((value) => buildDirectSiteUrl(value) !== null, 'כתובת האתר הישיר אינה תקינה.'),
})
export type ChannelLinks = z.infer<typeof channelLinksSchema>

/** The values to store: Booking is reduced to its canonical page address. */
export function normalizeChannelLinks(links: ChannelLinks): ChannelLinks {
  const booking = parseBookingTarget(links.booking)
  return { airbnb: links.airbnb, booking: booking ? canonicalBookingUrl(booking) : '', direct: links.direct }
}
