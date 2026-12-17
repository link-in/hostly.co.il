/**
 * בדיקת הקלט של עדכון יומן (מחיר, מינימום לילות, חסימה ושחרור) לפני שהוא נשלח ל-Beds24.
 * מותרים רק השדות שלוח הבקרה שולח; כל שדה אחר נדחה, כדי שערך שגוי מהמסך לא יגיע ליומן החי.
 */
import { z } from 'zod'
import { MAX_NIGHTLY_PRICE } from '@/lib/dashboard/bulkPrice'

export const MAX_MIN_STAY = 365
export const MAX_RANGE_DAYS = 731
export const MAX_CALENDAR_ENTRIES = 1000
export const MAX_ROOMS_PER_REQUEST = 20

const MS_PER_DAY = 24 * 60 * 60 * 1000

const toUtcTime = (isoDate: string): number => Date.parse(`${isoDate}T00:00:00Z`)

/** תאריך אמיתי בפורמט YYYY-MM-DD (למשל 2026-02-30 נדחה). */
function isRealIsoDate(value: string): boolean {
  const time = toUtcTime(value)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'תאריך חייב להיות בפורמט YYYY-MM-DD' })
  .refine(isRealIsoDate, { error: 'תאריך לא קיים' })

const roomIdField = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().regex(/^\d+$/, { error: 'מזהה חדר לא תקין' }))

const calendarEntrySchema = z
  .strictObject({
    from: isoDate,
    to: isoDate,
    price1: z
      .number({ error: 'המחיר חייב להיות מספר' })
      .positive({ error: 'המחיר חייב להיות גדול מאפס' })
      .max(MAX_NIGHTLY_PRICE, { error: 'המחיר גבוה מדי' })
      .optional(),
    minStay: z
      .number({ error: 'מינימום לילות חייב להיות מספר' })
      .int({ error: 'מינימום לילות חייב להיות מספר שלם' })
      .min(1, { error: 'מינימום לילות חייב להיות 1 ומעלה' })
      .max(MAX_MIN_STAY, { error: 'מינימום לילות גבוה מדי' })
      .optional(),
    numAvail: z
      .number({ error: 'זמינות חייבת להיות 0 או 1' })
      .int({ error: 'זמינות חייבת להיות 0 או 1' })
      .min(0, { error: 'זמינות חייבת להיות 0 או 1' })
      .max(1, { error: 'זמינות חייבת להיות 0 או 1' })
      .optional(),
    override: z.enum(['none', 'blackout'], { error: 'ערך חסימה לא מוכר' }).optional(),
  })
  .refine((entry) => entry.from <= entry.to, { error: 'תאריך ההתחלה מאוחר מתאריך הסיום' })
  .refine((entry) => (toUtcTime(entry.to) - toUtcTime(entry.from)) / MS_PER_DAY < MAX_RANGE_DAYS, {
    error: 'טווח התאריכים ארוך מדי',
  })
  .refine(
    (entry) =>
      entry.price1 !== undefined ||
      entry.minStay !== undefined ||
      entry.numAvail !== undefined ||
      entry.override !== undefined,
    { error: 'רשומה בלי שום שינוי' },
  )

const roomUpdateSchema = z.strictObject({
  roomId: roomIdField.optional(),
  calendar: z
    .array(calendarEntrySchema)
    .min(1, { error: 'לא נשלחו תאריכים לעדכון' })
    .max(MAX_CALENDAR_ENTRIES, { error: 'יותר מדי רשומות בבקשה אחת' }),
})

const roomUpdatesSchema = z
  .array(roomUpdateSchema, { error: 'מבנה הבקשה לא תקין' })
  .min(1, { error: 'הבקשה ריקה' })
  .max(MAX_ROOMS_PER_REQUEST, { error: 'יותר מדי חדרים בבקשה אחת' })

export type CalendarUpdateEntry = z.infer<typeof calendarEntrySchema>
export type RoomCalendarUpdate = z.infer<typeof roomUpdateSchema>

export type ParsedCalendarUpdate = { ok: true; updates: RoomCalendarUpdate[] } | { ok: false; error: string }

const INVALID_BODY_MESSAGE = 'הנתונים שנשלחו אינם תקינים'

function describeIssue(issue: z.core.$ZodIssue): string {
  return issue.code === 'unrecognized_keys' ? `שדה לא מורשה: ${issue.keys.join(', ')}` : issue.message
}

/** מקבל עדכון של חדר אחד או מערך של עדכונים, ומחזיר תמיד מערך בדוק. */
export function parseCalendarUpdateBody(body: unknown): ParsedCalendarUpdate {
  const result = roomUpdatesSchema.safeParse(Array.isArray(body) ? body : [body])
  if (!result.success) {
    const issue = result.error.issues[0]
    return { ok: false, error: issue ? `${INVALID_BODY_MESSAGE}: ${describeIssue(issue)}` : INVALID_BODY_MESSAGE }
  }
  return { ok: true, updates: result.data }
}
