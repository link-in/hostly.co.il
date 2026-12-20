import { indexRates, lowestAvailablePrice, type NightlyRate } from '../availability/nightlyRates'
import { isValidContactValue, type SiteContact } from '../contact'
import { getCoverImage } from '../selectors'
import { buildSiteHost } from '../siteAddress'
import { buildStayDeepLinkTemplate } from '../stayDeepLink'
import type { LandingDraft } from '../types'

const MAX_IMAGES = 10
const SITE_COUNTRY = 'IL'

type JsonLd = Record<string, unknown>

function orderedImageUrls(draft: LandingDraft): string[] {
  const cover = getCoverImage(draft)
  const rest = draft.images.filter((image) => image.id !== cover?.id)
  return (cover ? [cover, ...rest] : rest).slice(0, MAX_IMAGES).map((image) => image.url)
}

function contactPoints(contact: SiteContact): JsonLd {
  const phone = [contact.phone, contact.whatsapp].map((value) => value.trim()).find((value) => value && isValidContactValue('phone', value))
  const email = contact.email.trim()
  return {
    ...(phone && { telephone: phone }),
    ...(email && isValidContactValue('email', email) && { email }),
  }
}

/** Lowest bookable nightly price in the window, falling back to the base price set in the builder. */
export function fromNightlyPrice(draft: LandingDraft, nights: readonly NightlyRate[] | null): number | null {
  const lowest = nights && nights.length > 0 ? lowestAvailablePrice(indexRates(nights)) : null
  const price = lowest ?? draft.booking.basePrice
  return price !== null && price > 0 ? price : null
}

function offer(draft: LandingDraft, price: number | null, url: string): JsonLd {
  if (price === null) return {}
  return {
    makesOffer: {
      '@type': 'Offer',
      url,
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price,
        priceCurrency: draft.booking.currency,
        unitText: 'night',
      },
    },
  }
}

/** schema.org data that lets search engines and AI assistants read the property without running the page. */
export function buildLodgingStructuredData(draft: LandingDraft, nights: readonly NightlyRate[] | null): JsonLd {
  const { content, booking } = draft
  const url = `https://${buildSiteHost(draft.siteAddress)}`
  const name = content.siteTitle || content.heroTitle
  const images = orderedImageUrls(draft)

  return {
    '@context': 'https://schema.org',
    '@type': 'LodgingBusiness',
    name,
    url,
    description: content.description || content.heroSubtitle,
    ...(images.length > 0 && { image: images }),
    ...(content.city && {
      address: { '@type': 'PostalAddress', addressLocality: content.city, addressCountry: SITE_COUNTRY },
    }),
    ...contactPoints(draft.contact),
    ...(content.amenities.length > 0 && {
      amenityFeature: content.amenities.map((amenity) => ({ '@type': 'LocationFeatureSpecification', name: amenity })),
    }),
    ...(booking.maxGuests !== null && {
      containsPlace: {
        '@type': 'Accommodation',
        name,
        occupancy: { '@type': 'QuantitativeValue', maxValue: booking.maxGuests },
      },
    }),
    ...offer(draft, fromNightlyPrice(draft, nights), url),
    potentialAction: {
      '@type': 'ReserveAction',
      target: { '@type': 'EntryPoint', urlTemplate: buildStayDeepLinkTemplate(url) },
    },
  }
}

/** Safe inside a `<script>` tag: owner-written text can't close it. */
export function serializeJsonLd(data: JsonLd): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
