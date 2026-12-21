import { describe, expect, it } from 'vitest'
import {
  ASSUMED_CHILD_AGE,
  buildAirbnbStayUrl,
  buildBookingStayUrl,
  buildDirectSiteUrl,
  canonicalBookingUrl,
  channelLinksSchema,
  normalizeChannelLinks,
  parseAirbnbListingId,
  parseBookingTarget,
} from './channelTargets'
import type { StayQuery } from './stay'

const stay: StayQuery = { checkIn: '2027-01-10', checkOut: '2027-01-12', adults: 2, children: 0 }

describe('parseAirbnbListingId', () => {
  it.each([
    ['1234567890', '1234567890'],
    ['  1234567890  ', '1234567890'],
    ['https://www.airbnb.com/rooms/1234567890?check_in=2027-01-01', '1234567890'],
    ['https://he.airbnb.com/rooms/1234567890', '1234567890'],
    ['https://www.airbnb.co.il/rooms/1234567890/', '1234567890'],
  ])('reads the listing from %s', (input, expected) => {
    expect(parseAirbnbListingId(input)).toBe(expected)
  })

  it.each([
    ['a link on another host', 'https://example.com/rooms/1234567890'],
    ['a host that only looks like Airbnb', 'https://airbnb.com.example.org/rooms/1234567890'],
    ['an internal address', 'http://127.0.0.1/rooms/1234567890'],
    ['an Airbnb page that is not a listing', 'https://www.airbnb.com/users/show/1234567890'],
    ['a script address', 'javascript:alert(1)'],
    ['plain words', 'my listing'],
    ['nothing', ''],
  ])('refuses %s', (_label, input) => {
    expect(parseAirbnbListingId(input)).toBeNull()
  })
})

describe('parseBookingTarget', () => {
  it.each([
    ['https://www.booking.com/hotel/il/some-place.html', { country: 'il', slug: 'some-place' }],
    ['https://www.booking.com/hotel/il/some-place.he.html?aid=1&sid=secret', { country: 'il', slug: 'some-place' }],
    ['https://booking.com/hotel/gr/villa-2.en-gb.html', { country: 'gr', slug: 'villa-2' }],
  ])('reads the property from %s', (input, expected) => {
    expect(parseBookingTarget(input)).toEqual(expected)
  })

  it.each([
    ['a bare property name', 'some-place'],
    ['a numeric hotel id', '1234567'],
    ['another host', 'https://example.com/hotel/il/some-place.html'],
    ['a host that only looks like Booking', 'https://www.booking.com.example.org/hotel/il/some-place.html'],
    ['a search page', 'https://www.booking.com/searchresults.html?ss=some+place'],
    ['an internal address', 'http://169.254.169.254/hotel/il/some-place.html'],
    ['nothing', ''],
  ])('refuses %s', (_label, input) => {
    expect(parseBookingTarget(input)).toBeNull()
  })

  it('stores the link without its query string', () => {
    const target = parseBookingTarget('https://www.booking.com/hotel/il/some-place.he.html?aid=1&sid=secret')
    expect(canonicalBookingUrl(target!)).toBe('https://www.booking.com/hotel/il/some-place.html')
  })
})

describe('stay links', () => {
  it('builds the Airbnb listing link for the stay on airbnb.com', () => {
    const url = new URL(buildAirbnbStayUrl('1234567890', { ...stay, adults: 3, children: 1 }))
    expect(url.origin + url.pathname).toBe('https://www.airbnb.com/rooms/1234567890')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      check_in: '2027-01-10',
      check_out: '2027-01-12',
      adults: '3',
      children: '1',
      currency: 'ILS',
    })
  })

  it('leaves the children parameter out when there are none', () => {
    expect(new URL(buildAirbnbStayUrl('1234567890', stay)).searchParams.has('children')).toBe(false)
  })

  it('builds the Booking property link for the stay, in shekels, with an age per child', () => {
    const url = new URL(buildBookingStayUrl({ country: 'il', slug: 'some-place' }, { ...stay, children: 2 }))
    expect(url.origin + url.pathname).toBe('https://www.booking.com/hotel/il/some-place.he.html')
    expect(url.searchParams.get('checkin')).toBe('2027-01-10')
    expect(url.searchParams.get('checkout')).toBe('2027-01-12')
    expect(url.searchParams.get('group_adults')).toBe('2')
    expect(url.searchParams.get('group_children')).toBe('2')
    expect(url.searchParams.getAll('age')).toEqual([String(ASSUMED_CHILD_AGE), String(ASSUMED_CHILD_AGE)])
    expect(url.searchParams.get('selected_currency')).toBe('ILS')
  })
})

describe('buildDirectSiteUrl', () => {
  it.each([
    ['my-place', 'https://my-place.hostly.co.il'],
    ['my-place.co.il', 'https://my-place.co.il'],
    ['https://My-Place.co.il/', 'https://my-place.co.il'],
    ['https://my-place.co.il/book', 'https://my-place.co.il/book'],
  ])('turns %s into a link', (input, expected) => {
    expect(buildDirectSiteUrl(input)).toBe(expected)
  })

  it.each([[''], ['javascript:alert(1)'], ['http://localhost:3000'], ['not a site']])('refuses %s', (input) => {
    expect(buildDirectSiteUrl(input)).toBeNull()
  })
})

describe('channelLinksSchema', () => {
  it('accepts valid links and empty fields', () => {
    const result = channelLinksSchema.safeParse({ airbnb: '1234567890', booking: '', direct: 'my-place.co.il' })
    expect(result.success).toBe(true)
  })

  it('treats missing fields as empty', () => {
    const result = channelLinksSchema.safeParse({})
    expect(result.success && result.data).toEqual({ airbnb: '', booking: '', direct: '' })
  })

  it.each([
    ['airbnb', { airbnb: 'https://example.com/rooms/1234567890' }],
    ['booking', { booking: 'some-place' }],
    ['direct', { direct: 'http://localhost' }],
  ])('rejects a bad %s link', (field, input) => {
    const result = channelLinksSchema.safeParse(input)
    expect(result.success).toBe(false)
    if (!result.success) expect(result.error.issues[0].path).toEqual([field])
  })

  it('stores Booking links in their canonical form', () => {
    const links = normalizeChannelLinks({
      airbnb: '1234567890',
      booking: 'https://www.booking.com/hotel/il/some-place.he.html?sid=secret',
      direct: '',
    })
    expect(links.booking).toBe('https://www.booking.com/hotel/il/some-place.html')
  })
})
