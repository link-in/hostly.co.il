import { beds24Request, type OnboardingCallContext } from '../beds24Client'
import { multiplePostResponseSchema } from '../schemas'
import { DEFAULT_MIN_STAY_RULE, WEEKEND_NIGHT_WEEKDAYS, type MinStayRule } from '@/lib/dashboard/minStay'

export interface BasePriceInput {
  roomId: string
  price: number
  /** ערך אחיד לכל הימים. חסר: מינימום הלילות נקבע לכל לילה לפי `minStayRule`. */
  minStay?: number
  /** כלל הנכס לפי היום בשבוע. חסר: כלל ברירת המחדל. */
  minStayRule?: MinStayRule
  months: number
}

export interface BasePriceResult extends Record<string, unknown> {
  price: number
  /** קיים כשהוגדר ערך אחיד לכל הימים. */
  minStay?: number
  /** קיים כשמינימום הלילות נקבע לפי היום בשבוע. */
  minStayRule?: MinStayRule
  from: string
  to: string
}

export interface BasePriceCalendarEntry {
  from: string
  to: string
  price1: number
  numAvail: 1
  minStay: number
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

const parseUtcDate = (iso: string): Date => new Date(`${iso}T00:00:00Z`)

export function buildBasePriceRange(months: number, today = new Date()): { from: string; to: string } {
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))
  const end = new Date(start)
  end.setUTCMonth(end.getUTCMonth() + months)
  return { from: formatDate(start), to: formatDate(end) }
}

/**
 * טווחי מינימום לילות לפי היום בשבוע, מ-`from` עד `to` כולל.
 * התאריכים הם תאריכי יומן (UTC), כך שהיום בשבוע לא תלוי באזור הזמן של השרת.
 * ימים רצופים עם אותו מינימום מאוחדים לטווח אחד.
 */
export function buildMinStayRanges(
  range: { from: string; to: string },
  rule: MinStayRule,
): Array<{ from: string; to: string; minStay: number }> {
  const ranges: Array<{ from: string; to: string; minStay: number }> = []
  const last = parseUtcDate(range.to)
  for (const cursor = parseUtcDate(range.from); cursor <= last; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const minStay = WEEKEND_NIGHT_WEEKDAYS.includes(cursor.getUTCDay()) ? rule.weekendMinStay : rule.midweekMinStay
    const date = formatDate(cursor)
    const current = ranges.at(-1)
    if (current && current.minStay === minStay) current.to = date
    else ranges.push({ from: date, to: date, minStay })
  }
  return ranges
}

export function buildBasePricePayload(input: BasePriceInput, range: { from: string; to: string }) {
  const calendar: BasePriceCalendarEntry[] =
    input.minStay !== undefined
      ? [{ from: range.from, to: range.to, price1: input.price, numAvail: 1, minStay: input.minStay }]
      : buildMinStayRanges(range, input.minStayRule ?? DEFAULT_MIN_STAY_RULE).map((entry) => ({
          from: entry.from,
          to: entry.to,
          price1: input.price,
          numAvail: 1,
          minStay: entry.minStay,
        }))
  return [{ roomId: Number(input.roomId), calendar }]
}

/** Sets a flat base price and opens availability for the given number of months. */
export async function setBasePrice(
  ctx: OnboardingCallContext,
  input: BasePriceInput,
  today = new Date(),
): Promise<BasePriceResult> {
  const range = buildBasePriceRange(input.months, today)
  await beds24Request(ctx, {
    method: 'POST',
    path: '/inventory/rooms/calendar',
    body: buildBasePricePayload(input, range),
    schema: multiplePostResponseSchema,
  })
  return input.minStay !== undefined
    ? { price: input.price, minStay: input.minStay, ...range }
    : { price: input.price, minStayRule: input.minStayRule ?? DEFAULT_MIN_STAY_RULE, ...range }
}
