import { z } from 'zod'

/** לילות סוף שבוע בישראל: חמישי ושישי (`Date.getDay()`: 4 = חמישי, 5 = שישי). */
export const WEEKEND_NIGHT_WEEKDAYS: readonly number[] = [4, 5]

export const isWeekendNight = (date: Date): boolean => WEEKEND_NIGHT_WEEKDAYS.includes(date.getDay())

/** שדה ריק: מינימום הלילות נקבע לפי היום בשבוע (ראו `defaultMinStayForNight`). */
export const DEFAULT_MIN_STAY_INPUT = ''

/** הגבול העליון למינימום לילות, זהה לגבול שבבדיקת הקלט של עדכון יומן. */
export const MAX_RULE_MIN_STAY = 365

/**
 * כלל מינימום הלילות של נכס: ערך ללילות סוף שבוע (חמישי ושישי) וערך לשאר הלילות.
 * נשמר לכל נכס בטבלה `property_settings`; נכס בלי הגדרה מקבל את `DEFAULT_MIN_STAY_RULE`.
 */
export interface MinStayRule {
  weekendMinStay: number
  midweekMinStay: number
}

/** כלל ברירת המחדל: 2 לילות בלילות סוף שבוע (חמישי ושישי), לילה אחד בשאר הלילות. */
export const WEEKEND_MIN_STAY = 2
export const MIDWEEK_MIN_STAY = 1
export const DEFAULT_MIN_STAY_RULE: MinStayRule = Object.freeze({
  weekendMinStay: WEEKEND_MIN_STAY,
  midweekMinStay: MIDWEEK_MIN_STAY,
})

const INVALID_RULE_MESSAGE = `מינימום לילות חייב להיות מספר שלם בין 1 ל-${MAX_RULE_MIN_STAY}.`

const ruleNights = z
  .number({ error: INVALID_RULE_MESSAGE })
  .int({ error: INVALID_RULE_MESSAGE })
  .min(1, { error: INVALID_RULE_MESSAGE })
  .max(MAX_RULE_MIN_STAY, { error: INVALID_RULE_MESSAGE })

export const minStayRuleSchema = z.strictObject({ weekendMinStay: ruleNights, midweekMinStay: ruleNights })

export const defaultMinStayForNight = (date: Date, rule: MinStayRule = DEFAULT_MIN_STAY_RULE): number =>
  isWeekendNight(date) ? rule.weekendMinStay : rule.midweekMinStay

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

/** תשובת `/api/dashboard/min-stay-rule`. תשובה חסרה או לא תקינה מחזירה את כלל ברירת המחדל. */
export function parseMinStayRuleResponse(json: unknown): MinStayRule {
  const rule = json && typeof json === 'object' ? (json as { rule?: unknown }).rule : undefined
  const parsed = minStayRuleSchema.safeParse(rule)
  return parsed.success ? parsed.data : DEFAULT_MIN_STAY_RULE
}
