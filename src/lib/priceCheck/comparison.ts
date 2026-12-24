/**
 * Compares what a site showed with what Beds24 gives for the same stay.
 * A difference here is the sign of a sync problem.
 */
import type { Beds24Quote, ChannelReading } from './types'

/** Sites round to whole shekels. */
export const MATCH_TOLERANCE = 1

export type PriceVerdict =
  | 'match'
  | 'site_higher'
  | 'site_lower'
  /** The site refuses the stay although Beds24 would sell it. */
  | 'site_closed'
  /** The site sells the stay although Beds24 would not. */
  | 'site_open'
  /** Neither side sells the stay. */
  | 'both_closed'
  | 'no_comparison'

export interface PriceComparison {
  verdict: PriceVerdict
  /** Site price minus Beds24 price, in ₪. */
  difference: number | null
  differencePercent: number | null
}

const MISMATCHES = new Set<PriceVerdict>(['site_higher', 'site_lower', 'site_closed', 'site_open'])
const AGREEMENTS = new Set<PriceVerdict>(['match', 'both_closed'])

export interface RunSummary {
  /** Channels that disagree with Beds24. */
  mismatches: number
  /** Channels that agree with Beds24. */
  agreements: number
  /** Channels that could not be compared. */
  unknown: number
}

export function summarizeVerdicts(verdicts: readonly PriceVerdict[]): RunSummary {
  const mismatches = verdicts.filter((verdict) => MISMATCHES.has(verdict)).length
  const agreements = verdicts.filter((verdict) => AGREEMENTS.has(verdict)).length
  return { mismatches, agreements, unknown: verdicts.length - mismatches - agreements }
}

const verdictOnly = (verdict: PriceVerdict): PriceComparison => ({ verdict, difference: null, differencePercent: null })

const BEDS24_REFUSES = new Set<Beds24Quote['status']>(['closed', 'min_stay', 'no_price', 'no_offer'])

/** Beds24 prices include VAT, so a price shown without it is compared with VAT added. */
export function compareSiteToBeds24(
  reading: (Pick<ChannelReading, 'status' | 'total'> & Partial<Pick<ChannelReading, 'totalWithVat'>>) | null | undefined,
  quote: Pick<Beds24Quote, 'status' | 'total'> | null | undefined,
): PriceComparison {
  if (!reading || !quote || quote.status === 'error') return verdictOnly('no_comparison')
  const beds24Sells = quote.status === 'bookable' && quote.total !== null

  if (reading.status === 'unavailable') {
    if (beds24Sells) return verdictOnly('site_closed')
    return verdictOnly(BEDS24_REFUSES.has(quote.status) ? 'both_closed' : 'no_comparison')
  }
  if (reading.status !== 'read' || reading.total === null) return verdictOnly('no_comparison')
  if (!beds24Sells || quote.total === null) return verdictOnly('site_open')

  const difference = (reading.totalWithVat ?? reading.total) - quote.total
  const differencePercent = quote.total > 0 ? Math.round((difference / quote.total) * 1000) / 10 : null
  if (Math.abs(difference) <= MATCH_TOLERANCE) return { verdict: 'match', difference: 0, differencePercent: 0 }
  return { verdict: difference > 0 ? 'site_higher' : 'site_lower', difference, differencePercent }
}
