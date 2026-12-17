import { describe, it, expect } from 'vitest'
import { effectiveNumAvail, hasAvailabilityInfo, isClosedDay, parseBeds24Calendar, priceForGuests } from './calendar'
import { beds24CalendarResponse } from '@/__tests__/fixtures/beds24'

describe('parseBeds24Calendar — shapes', () => {
  it('expands range entries per room, with every field Beds24 sent', () => {
    const days = parseBeds24Calendar({
      data: [{
        roomId: 638851,
        calendar: [{ from: '2026-12-16', to: '2026-12-18', price1: 500, price2: 550, numAvail: 1, minStay: 2, override: 'none' }],
      }],
    })
    expect(days).toHaveLength(3)
    expect(days[0]).toEqual({
      date: '2026-12-16', roomId: '638851', price: 500, prices: { 1: 500, 2: 550 }, numAvail: 1, override: 'none', minStay: 2,
    })
    expect(days.map((d) => d.date)).toEqual(['2026-12-16', '2026-12-17', '2026-12-18'])
  })

  it('reads row-per-day calendars', () => {
    const days = parseBeds24Calendar({ data: [{ roomId: 1, calendar: [{ rows: [{ date: '2026-12-16', price1: 400 }, { date: '2026-12-17', price: 450 }] }] }] })
    expect(days.map(({ date, price }) => ({ date, price }))).toEqual([
      { date: '2026-12-16', price: 400 },
      { date: '2026-12-17', price: 450 },
    ])
  })

  it('reads single-day entries, a bare calendar and a bare array', () => {
    expect(parseBeds24Calendar({ data: [{ roomId: 1, calendar: [{ date: '2026-12-16', price1: 400 }] }] })[0]).toMatchObject({ date: '2026-12-16', price: 400 })
    expect(parseBeds24Calendar({ calendar: [{ from: '2026-12-16', to: '2026-12-16', price1: 400 }] })[0]).toMatchObject({ date: '2026-12-16', roomId: null })
    expect(parseBeds24Calendar([{ roomId: 2, calendar: [{ date: '2026-12-16', price1: 400 }] }])[0]).toMatchObject({ roomId: '2' })
  })

  it('reads the fixture used by the route tests', () => {
    expect(parseBeds24Calendar(beds24CalendarResponse()).length).toBeGreaterThan(0)
  })

  it('takes a price from a nested prices object or array', () => {
    expect(parseBeds24Calendar({ calendar: [{ date: '2026-12-16', prices: { price1: 300 } }] })[0].price).toBe(300)
    expect(parseBeds24Calendar({ calendar: [{ date: '2026-12-16', prices: [{ price: 310 }] }] })[0].price).toBe(310)
  })

  it('keeps days without a price or availability, and leaves the missing fields undefined', () => {
    const [day] = parseBeds24Calendar({ calendar: [{ date: '2026-12-16', override: 'Blackout' }] })
    expect(day).toEqual({ date: '2026-12-16', roomId: null, price: undefined, prices: {}, numAvail: undefined, override: 'blackout', minStay: undefined })
  })

  it('does not shift dates by the server time zone', () => {
    const days = parseBeds24Calendar({ calendar: [{ from: '2026-07-12', to: '2026-07-12', price1: 1 }] })
    expect(days.map((d) => d.date)).toEqual(['2026-07-12'])
  })

  it.each([[null], [undefined], ['oops'], [{ data: 'x' }], [{ data: [{ roomId: 1, calendar: [{ from: 'bad', to: 'worse' }] }] }]])(
    'returns nothing for %j',
    (data) => {
      expect(parseBeds24Calendar(data)).toEqual([])
    },
  )
})

describe('availability helpers', () => {
  it('a blackout or zero units closes the day', () => {
    expect(isClosedDay({ override: 'blackout' })).toBe(true)
    expect(isClosedDay({ numAvail: 0 })).toBe(true)
    expect(isClosedDay({ numAvail: 1, override: 'none' })).toBe(false)
    expect(isClosedDay({})).toBe(false)
  })

  it('effective units: 0 when closed, as sent otherwise, 1 when nothing was sent', () => {
    expect(effectiveNumAvail({ numAvail: 2 })).toBe(2)
    expect(effectiveNumAvail({ numAvail: 2, override: 'blackout' })).toBe(0)
    expect(effectiveNumAvail({})).toBe(1)
  })

  it('availability info means explicit units or an override', () => {
    expect(hasAvailabilityInfo({})).toBe(false)
    expect(hasAvailabilityInfo({ numAvail: 0 })).toBe(true)
    expect(hasAvailabilityInfo({ override: 'none' })).toBe(true)
  })
})

describe('priceForGuests', () => {
  const day = { price: 500, prices: { 1: 500, 2: 550, 4: 700 } }

  it('uses the exact guest count, then the next lower one', () => {
    expect(priceForGuests(day, 2)).toBe(550)
    expect(priceForGuests(day, 3)).toBe(550)
    expect(priceForGuests(day, 6)).toBe(700)
  })

  it('falls back to the base price', () => {
    expect(priceForGuests({ price: 420, prices: {} }, 3)).toBe(420)
    expect(priceForGuests({ price: undefined, prices: {} }, 1)).toBeUndefined()
  })
})
