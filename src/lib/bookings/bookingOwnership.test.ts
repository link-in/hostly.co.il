import { describe, it, expect } from 'vitest'
import { findBookingLocation, isBookingOwnedBy } from './bookingOwnership'
import { buildDashboardScope } from '@/lib/auth/dashboardAccess'

const scope = buildDashboardScope({ id: 'user-1', propertyId: '306559', roomId: '638851:נוף,672381:גן' })

describe('findBookingLocation', () => {
  it('reads the { data: [...] } shape that Beds24 returns', () => {
    const json = { success: true, data: [{ id: 55555, propertyId: 306559, roomId: 638851, status: 'confirmed' }] }
    expect(findBookingLocation(json, '55555')).toEqual({ id: '55555', propertyId: '306559', roomId: '638851' })
  })

  it('reads a plain array as well', () => {
    expect(findBookingLocation([{ id: '55555', propertyId: '306559', roomId: '672381' }], '55555')).toMatchObject({ roomId: '672381' })
  })

  it('ignores other bookings in the response', () => {
    const json = { data: [{ id: 11111, propertyId: 306559, roomId: 638851 }] }
    expect(findBookingLocation(json, '55555')).toBeNull()
  })

  it.each([
    ['missing room', { data: [{ id: 55555, propertyId: 306559 }] }],
    ['missing property', { data: [{ id: 55555, roomId: 638851 }] }],
    ['unexpected shape', { error: 'nope' }],
    ['null', null],
  ])('returns null for %s', (_case, json) => {
    expect(findBookingLocation(json, '55555')).toBeNull()
  })
})

describe('isBookingOwnedBy', () => {
  it('accepts a booking in one of the user rooms, in the user property', () => {
    expect(isBookingOwnedBy(scope, { id: '1', propertyId: '306559', roomId: '672381' })).toBe(true)
  })

  it('rejects a booking in a room the user does not have', () => {
    expect(isBookingOwnedBy(scope, { id: '1', propertyId: '306559', roomId: '999999' })).toBe(false)
  })

  it('rejects a booking in another property, even with a matching room id', () => {
    expect(isBookingOwnedBy(scope, { id: '1', propertyId: '777777', roomId: '638851' })).toBe(false)
  })

  it('rejects everything for a user without a property', () => {
    const empty = { userId: 'user-2', propertyId: undefined, roomIds: [] }
    expect(isBookingOwnedBy(empty, { id: '1', propertyId: '306559', roomId: '638851' })).toBe(false)
  })
})
