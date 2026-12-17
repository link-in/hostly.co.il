import { describe, it, expect } from 'vitest'
import { buildPriceCalendar } from './priceCalendar'

// דצמבר 2026: ה-16 רביעי, ה-17 חמישי, ה-18 שישי, ה-19 שבת, ה-20 ראשון.
const december = (day: number) => new Date(2026, 11, day)

describe('buildPriceCalendar', () => {
  it('splits a selection by weekday: 2 nights on Thursday and Friday, 1 night otherwise', () => {
    const calendar = buildPriceCalendar([16, 17, 18, 19, 20].map(december), 700)

    expect(calendar).toEqual([
      { from: '2026-12-16', to: '2026-12-16', minStay: 1, price1: 700, numAvail: 1, override: 'none' },
      { from: '2026-12-17', to: '2026-12-18', minStay: 2, price1: 700, numAvail: 1, override: 'none' },
      { from: '2026-12-19', to: '2026-12-20', minStay: 1, price1: 700, numAvail: 1, override: 'none' },
    ])
  })

  it('keeps the weekend minimum when only Thursday and Friday are selected', () => {
    expect(buildPriceCalendar([17, 18].map(december), 700)).toEqual([
      { from: '2026-12-17', to: '2026-12-18', minStay: 2, price1: 700, numAvail: 1, override: 'none' },
    ])
  })

  it('applies an explicit minimum to every selected night', () => {
    expect(buildPriceCalendar([16, 17, 18, 19].map(december), 900, 3)).toEqual([
      { from: '2026-12-16', to: '2026-12-19', minStay: 3, price1: 900, numAvail: 1, override: 'none' },
    ])
  })

  it('handles unsorted, non-consecutive nights', () => {
    const calendar = buildPriceCalendar([24, 16, 21].map(december), 500)

    expect(calendar.map((entry) => [entry.from, entry.to, entry.minStay])).toEqual([
      ['2026-12-16', '2026-12-16', 1],
      ['2026-12-21', '2026-12-21', 1],
      ['2026-12-24', '2026-12-24', 2],
    ])
  })

  it('returns an empty list when no nights are selected', () => {
    expect(buildPriceCalendar([], 500)).toEqual([])
  })

  it('splits by the property rule when one is given', () => {
    expect(buildPriceCalendar([16, 17, 18].map(december), 700, undefined, { weekendMinStay: 3, midweekMinStay: 2 })).toEqual([
      { from: '2026-12-16', to: '2026-12-16', minStay: 2, price1: 700, numAvail: 1, override: 'none' },
      { from: '2026-12-17', to: '2026-12-18', minStay: 3, price1: 700, numAvail: 1, override: 'none' },
    ])
  })

  it('an explicit value still wins over the property rule', () => {
    const calendar = buildPriceCalendar([16, 17].map(december), 700, 4, { weekendMinStay: 3, midweekMinStay: 2 })
    expect(calendar.map((entry) => entry.minStay)).toEqual([4])
  })
})
