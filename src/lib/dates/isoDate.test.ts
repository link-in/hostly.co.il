import { describe, it, expect } from 'vitest'
import { addIsoDays, buildHorizonRange, expandIsoDateRange, expandStayNights, parseIsoDate, toIsoDate } from './isoDate'

describe('toIsoDate / parseIsoDate', () => {
  it('round-trips a local date without shifting the day', () => {
    expect(toIsoDate(parseIsoDate('2026-07-12')!)).toBe('2026-07-12')
  })

  it('reads the date part of a timestamp', () => {
    expect(toIsoDate(parseIsoDate('2026-07-12T23:30:00Z')!)).toBe('2026-07-12')
  })

  it.each(['2026-02-30', '2026-13-01', 'abc', ''])('rejects %j', (value) => {
    expect(parseIsoDate(value)).toBeUndefined()
  })
})

describe('expandIsoDateRange', () => {
  it('includes both ends', () => {
    expect(expandIsoDateRange('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
  })

  it('crosses February in a leap year', () => {
    expect(expandIsoDateRange('2028-02-28', '2028-03-01')).toEqual(['2028-02-28', '2028-02-29', '2028-03-01'])
  })

  it('is empty for a reversed or invalid range', () => {
    expect(expandIsoDateRange('2026-07-12', '2026-07-11')).toEqual([])
    expect(expandIsoDateRange('nope', '2026-07-11')).toEqual([])
  })
})

describe('expandStayNights', () => {
  it('excludes the departure day', () => {
    expect(expandStayNights('2026-12-17', '2026-12-19')).toEqual(['2026-12-17', '2026-12-18'])
  })

  it('is empty for a same-day stay', () => {
    expect(expandStayNights('2026-12-17', '2026-12-17')).toEqual([])
  })
})

describe('addIsoDays', () => {
  it('moves across a month end', () => {
    expect(addIsoDays('2026-01-31', 1)).toBe('2026-02-01')
    expect(addIsoDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('buildHorizonRange', () => {
  it('runs from today to the same day N months later, using local fields', () => {
    expect(buildHorizonRange(12, new Date(2026, 11, 17, 23, 59))).toEqual({ startDate: '2026-12-17', endDate: '2027-12-17' })
  })
})
