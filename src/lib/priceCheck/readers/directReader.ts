/**
 * Asks the live direct booking site for the price of the stay, over its public
 * address and with the request its own booking window sends. Read-only: it asks
 * for a price and never starts a booking.
 */
import { SITE_ROOT_DOMAIN } from '@/lib/landingBuilder/siteAddress'
import type { StayQuery } from '../stay'
import { parsePublishedNights, parseSiteQuote } from './directParse'
import { requestPublicJson, type PublicRequest } from './publicRequest'
import type { SiteParse } from './siteParse'

const PRICE_PATH = '/api/public/calculate-price'

/** The address name of a site built with Hostly ("my-place" in my-place.<root domain>), or null for any other site. */
function hostlySiteName(hostname: string): string | null {
  const suffix = `.${SITE_ROOT_DOMAIN}`
  return hostname.endsWith(suffix) ? hostname.slice(0, -suffix.length) : null
}

export async function readDirectSite(siteUrl: string, stay: StayQuery, request: PublicRequest = requestPublicJson): Promise<SiteParse> {
  const { origin, hostname } = new URL(siteUrl)
  const siteName = hostlySiteName(hostname)
  if (siteName) return parsePublishedNights(await request(`${origin}/api/sites/${siteName}/availability`), stay)

  const answer = await request(`${origin}${PRICE_PATH}`, {
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    numAdult: stay.adults,
    numChild: stay.children,
  })
  return parseSiteQuote(answer, stay)
}
