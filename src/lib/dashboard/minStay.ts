import { z } from 'zod'
import { isWeekendNight } from '@/lib/dashboard/bulkPrice'

/** שדה ריק: מינימום הלילות נקבע לפי היום בשבוע (ראו `defaultMinStayForNight`). */
export const DEFAULT_MIN_STAY_INPUT = ''

/** כלל ברירת המחדל: 2 לילות בלילות סוף שבוע (חמישי ושישי), לילה אחד בשאר הלילות. */
export const WEEKEND_MIN_STAY = 2
export const MIDWEEK_MIN_STAY = 1

export const defaultMinStayForNight = (date: Date): number =>
  isWeekendNight(date) ? WEEKEND_MIN_STAY : MIDWEEK_MIN_STAY

const INVALID_MIN_STAY_MESSAGE = 'מינימום לילות חייב להיות מספר שלם, 1 ומעלה.'

const minStayField = z
  .string()
  .trim()
  .transform((value) => (value === '' ? undefined : Number(value)))
  .pipe(
    z
      .number({ error: INVALID_MIN_STAY_MESSAGE })
      .int({ error: INVALID_MIN_STAY_MESSAGE })
      .min(1, { error: INVALID_MIN_STAY_MESSAGE })
      .optional(),
  )

/** `value` חסר כשהשדה ריק, כלומר אין ערך מפורש וחל הכלל לפי היום בשבוע. */
export type ParsedMinStay = { ok: true; value?: number } | { ok: false; error: string }

export function parseMinStayInput(raw: string): ParsedMinStay {
  const result = minStayField.safeParse(raw)
  if (!result.success) {
    return { ok: false, error: result.error.issues[0]?.message ?? INVALID_MIN_STAY_MESSAGE }
  }
  return { ok: true, value: result.data }
}
