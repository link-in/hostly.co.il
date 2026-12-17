import { describe, expect, it } from 'vitest'
import { extractCreatedIds, parseCreatedPropertyRoomIds } from '@/lib/onboarding/beds24Response'
import { hasBeds24Failure } from '@/lib/onboarding/beds24Client'
import { Beds24RequestError } from '@/lib/onboarding/errors'
import { buildPropertyPayload, findNewProperty } from '@/lib/onboarding/steps/property'
import { buildBasePricePayload, buildBasePriceRange } from '@/lib/onboarding/steps/pricing'
import { toAirbnbListingSummary } from '@/lib/onboarding/steps/airbnb'
import { readAirbnbRoomStatus } from '@/lib/onboarding/steps/channels'
import { formatRoomIdValue } from '@/lib/onboarding/steps/clientRecords'
import {
  basePriceStepInputSchema,
  bookingComStepInputSchema,
  channelSettingsResponseSchema,
  propertyStepInputSchema,
} from '@/lib/onboarding/schemas'

describe('extractCreatedIds', () => {
  it('reads property and nested room IDs from a multi-item create response', () => {
    const body = [{ success: true, new: { id: 301, roomTypes: [{ id: 601 }] } }]
    expect(extractCreatedIds(body)).toEqual({ propertyId: '301', roomId: '601' })
  })

  it('reads flat propertyId / roomId shapes (Airbnb import)', () => {
    expect(extractCreatedIds([{ success: true, propertyId: 5, roomId: '9' }])).toEqual({ propertyId: '5', roomId: '9' })
    expect(extractCreatedIds({ data: { propertyId: 7, roomId: 8 } })).toEqual({ propertyId: '7', roomId: '8' })
  })

  it('reads nested property and room shapes returned by Airbnb import', () => {
    expect(extractCreatedIds([{ success: true, new: { property: { id: 401, roomTypes: [{ id: 801 }] } } }])).toEqual({
      propertyId: '401',
      roomId: '801',
    })
    expect(extractCreatedIds([{ success: true, new: { properties: [{ id: 402, rooms: [{ id: 802 }] }] } }])).toEqual({
      propertyId: '402',
      roomId: '802',
    })
  })

  it('returns only the property ID when no room is present', () => {
    expect(extractCreatedIds([{ new: { id: 301 } }])).toEqual({ propertyId: '301', roomId: undefined })
  })

  it('returns an empty object for unrecognised bodies', () => {
    expect(extractCreatedIds('oops')).toEqual({})
    expect(extractCreatedIds([])).toEqual({})
  })

  it('strict parser throws when an ID is missing', () => {
    expect(() => parseCreatedPropertyRoomIds([{ new: { id: 1 } }])).toThrow(Beds24RequestError)
  })
})

describe('hasBeds24Failure', () => {
  it('detects success:false on any item', () => {
    expect(hasBeds24Failure([{ success: true }, { success: false }])).toBe(true)
    expect(hasBeds24Failure({ success: false })).toBe(true)
  })

  it('treats bodies without success:false as OK', () => {
    expect(hasBeds24Failure([{ success: true }])).toBe(false)
    expect(hasBeds24Failure({ data: [] })).toBe(false)
    expect(hasBeds24Failure('text')).toBe(false)
  })
})

describe('buildPropertyPayload', () => {
  it('creates one property with a single nested room type', () => {
    expect(buildPropertyPayload({ name: 'Villa', propertyType: 'villa', maxPeople: 4, currency: 'ILS' })).toEqual([
      { name: 'Villa', propertyType: 'villa', currency: 'ILS', roomTypes: [{ name: 'Villa', qty: 1, maxPeople: 4 }] },
    ])
  })
})

describe('findNewProperty', () => {
  const existing = { propertyId: '1', roomIds: ['10'] }

  it('returns the single added property and its first room', () => {
    expect(findNewProperty([existing], [existing, { propertyId: '2', roomIds: ['20', '21'] }])).toEqual({
      propertyId: '2',
      roomId: '20',
    })
  })

  it('returns undefined when nothing or more than one property was added', () => {
    expect(findNewProperty([existing], [existing])).toBeUndefined()
    expect(findNewProperty([], [existing, { propertyId: '2', roomIds: ['20'] }])).toBeUndefined()
  })

  it('ignores added properties that have no rooms yet', () => {
    expect(findNewProperty([existing], [existing, { propertyId: '2', roomIds: [] }])).toBeUndefined()
  })
})

describe('base price helpers', () => {
  it('builds a UTC date range of N months from today', () => {
    expect(buildBasePriceRange(12, new Date('2026-10-12T22:30:00Z'))).toEqual({ from: '2026-10-12', to: '2027-10-12' })
  })

  it('builds the calendar payload with price1, availability and minStay', () => {
    const payload = buildBasePricePayload(
      { roomId: '601', price: 500, minStay: 2, months: 12 },
      { from: '2026-10-12', to: '2027-10-12' },
    )
    expect(payload).toEqual([
      { roomId: 601, calendar: [{ from: '2026-10-12', to: '2027-10-12', price1: 500, numAvail: 1, minStay: 2 }] },
    ])
  })

  // אוקטובר 2026: ה-12 הוא יום שני, לכן חמישי ושישי הם 15-16.
  it('splits the minimum stay by day of week when no single value is given (default rule)', () => {
    const payload = buildBasePricePayload({ roomId: '601', price: 500, months: 1 }, { from: '2026-10-12', to: '2026-10-25' })
    expect(payload[0].calendar).toEqual([
      { from: '2026-10-12', to: '2026-10-14', price1: 500, numAvail: 1, minStay: 1 },
      { from: '2026-10-15', to: '2026-10-16', price1: 500, numAvail: 1, minStay: 2 },
      { from: '2026-10-17', to: '2026-10-21', price1: 500, numAvail: 1, minStay: 1 },
      { from: '2026-10-22', to: '2026-10-23', price1: 500, numAvail: 1, minStay: 2 },
      { from: '2026-10-24', to: '2026-10-25', price1: 500, numAvail: 1, minStay: 1 },
    ])
  })

  it('uses the property rule when one is given', () => {
    const payload = buildBasePricePayload(
      { roomId: '601', price: 500, months: 1, minStayRule: { weekendMinStay: 3, midweekMinStay: 2 } },
      { from: '2026-10-14', to: '2026-10-16' },
    )
    expect(payload[0].calendar.map(({ from, to, minStay }) => ({ from, to, minStay }))).toEqual([
      { from: '2026-10-14', to: '2026-10-14', minStay: 2 },
      { from: '2026-10-15', to: '2026-10-16', minStay: 3 },
    ])
  })

  it('a twelve-month range starts and ends on the right dates and covers every day once', () => {
    const range = { from: '2026-10-12', to: '2027-10-12' }
    const calendar = buildBasePricePayload({ roomId: '601', price: 500, months: 12 }, range)[0].calendar
    expect(calendar[0].from).toBe(range.from)
    expect(calendar.at(-1)?.to).toBe(range.to)
    for (let i = 1; i < calendar.length; i++) {
      const previousEnd = new Date(`${calendar[i - 1].to}T00:00:00Z`)
      previousEnd.setUTCDate(previousEnd.getUTCDate() + 1)
      expect(calendar[i].from).toBe(previousEnd.toISOString().slice(0, 10))
    }
  })
})

describe('toAirbnbListingSummary', () => {
  it('normalises different listing field names', () => {
    expect(toAirbnbListingSummary({ id: 123, nickname: 'Loft', city: 'Haifa' })).toEqual({
      airbnbListingId: '123',
      name: 'Loft',
      address: 'Haifa',
      picture: undefined,
    })
  })

  it('normalises nested Beds24 airbnbListing payloads', () => {
    expect(toAirbnbListingSummary({
      airbnbListing: {
        listingId: '555',
        name: 'Villa on the river',
        address: { city: 'Dafna' },
        picture: 'https://example.test/listing.jpg',
      },
    })).toEqual({
      airbnbListingId: '555',
      name: 'Villa on the river',
      address: 'Dafna',
      picture: 'https://example.test/listing.jpg',
    })
  })

  it('falls back to a generated name and rejects listings without an ID', () => {
    expect(toAirbnbListingSummary({ listingId: '77' })?.name).toBe('מודעה 77')
    expect(toAirbnbListingSummary({ name: 'no id' })).toBeNull()
  })
})

describe('readAirbnbRoomStatus', () => {
  const settings = channelSettingsResponseSchema.parse({
    data: [{
      channel: 'airbnb',
      properties: [{ id: 301, multiplier: '1.21', roomTypes: [{ id: 601, enabled: true, airbnbListingId: 999 }] }],
    }],
  })

  it('reports connection, listing and multiplier for the client room', () => {
    expect(readAirbnbRoomStatus(settings, '301', '601')).toEqual({
      connected: true,
      airbnbListingId: '999',
      multiplier: 1.21,
    })
  })

  it('reports not connected for an unknown room', () => {
    expect(readAirbnbRoomStatus(settings, '301', '602')).toEqual({
      connected: false,
      airbnbListingId: null,
      multiplier: 1.21,
    })
  })
})

describe('formatRoomIdValue', () => {
  it('uses the id:name convention when a name exists', () => {
    expect(formatRoomIdValue('601', 'Villa')).toBe('601:Villa')
    expect(formatRoomIdValue('601')).toBe('601')
  })
})

describe('step input schemas', () => {
  it('applies property defaults in create mode', () => {
    expect(propertyStepInputSchema.parse({ mode: 'create', name: '  Villa  ' })).toEqual({
      mode: 'create',
      name: 'Villa',
      propertyType: 'apartment',
      maxPeople: 2,
      currency: 'ILS',
    })
  })

  it('rejects non-numeric Airbnb IDs in import mode', () => {
    const result = propertyStepInputSchema.safeParse({ mode: 'importAirbnb', airbnbUserId: 'abc', airbnbListingId: '1' })
    expect(result.success).toBe(false)
  })

  it('validates base price bounds', () => {
    expect(basePriceStepInputSchema.safeParse({ price: 0 }).success).toBe(false)
    expect(basePriceStepInputSchema.parse({ price: 450 })).toEqual({ price: 450, months: 12 })
  })

  it('accepts an empty or numeric Booking.com hotel ID only', () => {
    expect(bookingComStepInputSchema.safeParse({ hotelId: '' }).success).toBe(true)
    expect(bookingComStepInputSchema.safeParse({ hotelId: '12a' }).success).toBe(false)
  })
})
