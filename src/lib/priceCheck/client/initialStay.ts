/**
 * The stay the page opens with, from the link that led to it
 * (`?checkIn=…&checkOut=…&auto=true`, as the price calendar sends).
 */
import { toIsoDate } from '@/lib/dates/isoDate'
import { EMPTY_RANGE, type StayRange } from '@/lib/landingBuilder/dateRange'
import { stayQuerySchema, type StayQuery } from '../stay'

export const DEFAULT_ADULTS = 2
export const DEFAULT_CHILDREN = 0

export interface InitialStay {
  range: StayRange
  /** Run the check as soon as the page opens. */
  autoRun: boolean
}

type ParamReader = { get(name: string): string | null }

/** Today as a local calendar day, never shifted by the UTC offset. */
export const todayIso = (now: Date = new Date()): string => toIsoDate(now)

export function initialStayFromParams(params: ParamReader, today: string): InitialStay {
  const parsed = stayQuerySchema.safeParse({ checkIn: params.get('checkIn') ?? undefined, checkOut: params.get('checkOut') ?? undefined })
  if (!parsed.success || parsed.data.checkIn < today) return { range: EMPTY_RANGE, autoRun: false }
  return {
    range: { checkIn: parsed.data.checkIn, checkOut: parsed.data.checkOut },
    autoRun: params.get('auto') === 'true',
  }
}

/** The stay to check, or null while the dates are not a complete, valid range. */
export function toStayQuery(range: StayRange, adults: number, children: number): StayQuery | null {
  const parsed = stayQuerySchema.safeParse({ checkIn: range.checkIn ?? undefined, checkOut: range.checkOut ?? undefined, adults, children })
  return parsed.success ? parsed.data : null
}
