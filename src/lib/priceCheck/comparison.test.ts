import { describe, expect, it } from 'vitest'
import { compareSiteToBeds24, summarizeVerdicts } from './comparison'
import type { Beds24Quote, ChannelReading } from './types'

const reading = (status: ChannelReading['status'], total: number | null = null) => ({ status, total })
const quote = (status: Beds24Quote['status'], total: number | null = null) => ({ status, total })

describe('compareSiteToBeds24', () => {
  it('matches when the site shows the Beds24 price', () => {
    expect(compareSiteToBeds24(reading('read', 1400), quote('bookable', 1400))).toEqual({ verdict: 'match', difference: 0, differencePercent: 0 })
  })

  it('allows the one-shekel rounding of the sites', () => {
    expect(compareSiteToBeds24(reading('read', 1401), quote('bookable', 1400)).verdict).toBe('match')
  })

  it('reports a site price above Beds24', () => {
    expect(compareSiteToBeds24(reading('read', 1694), quote('bookable', 1400))).toEqual({
      verdict: 'site_higher',
      difference: 294,
      differencePercent: 21,
    })
  })

  it('reports a site price below Beds24', () => {
    expect(compareSiteToBeds24(reading('read', 1400), quote('bookable', 1800))).toEqual({
      verdict: 'site_lower',
      difference: -400,
      differencePercent: -22.2,
    })
  })

  it('compares with VAT when the site showed the price without it', () => {
    const withoutVat = { ...reading('read', 1187), totalWithVat: 1401 }
    expect(compareSiteToBeds24(withoutVat, quote('bookable', 1400)).verdict).toBe('match')
    expect(compareSiteToBeds24(withoutVat, quote('bookable', 1800))).toMatchObject({ verdict: 'site_lower', difference: -399 })
  })

  it('flags a site that refuses a stay Beds24 would sell', () => {
    expect(compareSiteToBeds24(reading('unavailable'), quote('bookable', 1400)).verdict).toBe('site_closed')
  })

  it.each<Beds24Quote['status']>(['closed', 'min_stay', 'no_price', 'no_offer'])(
    'flags a site that sells a stay Beds24 would not (%s)',
    (status) => {
      expect(compareSiteToBeds24(reading('read', 1400), quote(status)).verdict).toBe('site_open')
    },
  )

  it.each<Beds24Quote['status']>(['closed', 'min_stay', 'no_price', 'no_offer'])(
    'agrees when both sides refuse the stay (%s)',
    (status) => {
      expect(compareSiteToBeds24(reading('unavailable'), quote(status)).verdict).toBe('both_closed')
    },
  )

  it.each<ChannelReading['status']>(['blocked', 'not_configured', 'failed'])('does not compare a channel that was not read (%s)', (status) => {
    expect(compareSiteToBeds24(reading(status), quote('bookable', 1400)).verdict).toBe('no_comparison')
  })

  it('does not compare while a side is missing or Beds24 failed', () => {
    expect(compareSiteToBeds24(undefined, quote('bookable', 1400)).verdict).toBe('no_comparison')
    expect(compareSiteToBeds24(reading('read', 1400), undefined).verdict).toBe('no_comparison')
    expect(compareSiteToBeds24(reading('read', 1400), quote('error')).verdict).toBe('no_comparison')
    expect(compareSiteToBeds24(reading('unavailable'), quote('error')).verdict).toBe('no_comparison')
  })
})

describe('summarizeVerdicts', () => {
  it('counts mismatches, agreements and channels that were not compared', () => {
    expect(summarizeVerdicts(['match', 'site_higher', 'no_comparison'])).toEqual({ mismatches: 1, agreements: 1, unknown: 1 })
    expect(summarizeVerdicts(['both_closed', 'site_open', 'site_closed'])).toEqual({ mismatches: 2, agreements: 1, unknown: 0 })
  })
})
