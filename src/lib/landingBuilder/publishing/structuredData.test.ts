import { describe, expect, it } from 'vitest'
import type { NightlyRate } from '../availability/nightlyRates'
import { createInitialDraft } from '../draftReducer'
import type { LandingDraft } from '../types'
import { buildLodgingStructuredData, fromNightlyPrice, serializeJsonLd } from './structuredData'

const draft: LandingDraft = {
  ...createInitialDraft(),
  content: {
    siteTitle: 'נוף הרים',
    heroTitle: 'כותרת',
    heroSubtitle: 'בקתה בגליל',
    description: 'בקתת עץ עם ג׳קוזי',
    amenities: ['ג׳קוזי', 'Wi-Fi'],
    city: 'דפנה',
  },
  images: [
    { id: 'a', url: 'https://img.test/a.jpg', alt: '', source: 'import' },
    { id: 'b', url: 'https://img.test/b.jpg', alt: '', source: 'import' },
  ],
  coverImageId: 'b',
  booking: { basePrice: 700, currency: 'ILS', maxGuests: 4 },
  siteAddress: 'nof-harim',
  contact: { whatsapp: '050-1234567', phone: '', email: 'host@example.com' },
}

const night = (date: string, price: number, status: 'open' | 'booked' = 'open'): NightlyRate =>
  ({ date, price, available: status === 'open', minStay: 1 })

describe('buildLodgingStructuredData', () => {
  const data = buildLodgingStructuredData(draft, [night('2027-01-01', 650), night('2027-01-02', 500, 'booked'), night('2027-01-03', 800)])

  it('describes the property with its canonical URL', () => {
    expect(data).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'LodgingBusiness',
      name: 'נוף הרים',
      url: 'https://nof-harim.hostly.co.il',
      description: 'בקתת עץ עם ג׳קוזי',
      address: { '@type': 'PostalAddress', addressLocality: 'דפנה', addressCountry: 'IL' },
      telephone: '050-1234567',
      email: 'host@example.com',
    })
  })

  it('lists the cover image first', () => {
    expect(data.image).toEqual(['https://img.test/b.jpg', 'https://img.test/a.jpg'])
  })

  it('includes amenities and max occupancy', () => {
    expect(data.amenityFeature).toEqual([
      { '@type': 'LocationFeatureSpecification', name: 'ג׳קוזי' },
      { '@type': 'LocationFeatureSpecification', name: 'Wi-Fi' },
    ])
    expect(data.containsPlace).toMatchObject({ occupancy: { '@type': 'QuantitativeValue', maxValue: 4 } })
  })

  it('offers the lowest bookable nightly price', () => {
    expect(data.makesOffer).toMatchObject({
      priceSpecification: { '@type': 'UnitPriceSpecification', price: 650, priceCurrency: 'ILS', unitText: 'night' },
    })
  })

  it('publishes the booking deep link', () => {
    expect(data.potentialAction).toEqual({
      '@type': 'ReserveAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: 'https://nof-harim.hostly.co.il/?checkin={checkin}&checkout={checkout}&guests={guests}',
      },
    })
  })

  it('leaves out what the owner has not filled in', () => {
    const bare = buildLodgingStructuredData(
      { ...draft, images: [], content: { ...draft.content, city: '', amenities: [] }, booking: { basePrice: null, currency: 'ILS', maxGuests: null }, contact: { whatsapp: '', phone: 'abc', email: 'bad@' } },
      null,
    )
    for (const key of ['image', 'address', 'amenityFeature', 'containsPlace', 'makesOffer', 'telephone', 'email']) {
      expect(bare).not.toHaveProperty(key)
    }
  })
})

describe('fromNightlyPrice', () => {
  it('falls back to the base price without bookable nights', () => {
    expect(fromNightlyPrice(draft, null)).toBe(700)
    expect(fromNightlyPrice(draft, [night('2027-01-01', 650, 'booked')])).toBe(700)
  })

  it('is null when no price is known', () => {
    expect(fromNightlyPrice({ ...draft, booking: { ...draft.booking, basePrice: 0 } }, [])).toBeNull()
  })
})

describe('serializeJsonLd', () => {
  it('cannot close the surrounding script tag', () => {
    const json = serializeJsonLd({ name: '</script><script>alert(1)</script>' })
    expect(json).not.toContain('<')
    expect(JSON.parse(json)).toEqual({ name: '</script><script>alert(1)</script>' })
  })
})
