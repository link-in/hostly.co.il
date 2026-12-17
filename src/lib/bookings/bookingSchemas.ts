/**
 * בדיקת הקלט של יצירה, עדכון וביטול הזמנה לפני שהם נשלחים ל-Beds24.
 * מותרים רק השדות שלוח הבקרה שולח; כל שדה אחר נדחה, כדי שערך שגוי מהמסך לא יגיע להזמנה החיה.
 */
import { z } from 'zod'
import { isoDate } from '@/lib/dashboard/calendarUpdate'

export const MAX_BOOKINGS_PER_REQUEST = 10
export const MAX_BOOKING_TOTAL = 1_000_000
export const MAX_CLEANING_COST = 100_000
export const MAX_GUESTS = 50

const INVALID_BODY_MESSAGE = 'הנתונים שנשלחו אינם תקינים'

const numericId = (message: string) =>
  z
    .union([z.string(), z.number()], { error: message })
    .transform((value) => String(value).trim())
    .pipe(z.string().regex(/^\d+$/, { error: message }))

export const bookingIdField = numericId('מזהה הזמנה לא תקין')

/** חדר או נכס כפי שהמסך שולח אותם: מספר, מחרוזת, או השדה הגולמי מהחשבון (`id:name,id:name`). */
const looseIdField = z.union([z.string().max(1000), z.number()]).nullish()

const text = (max: number) => z.string().max(max, { error: 'הטקסט ארוך מדי' })
const phoneField = text(30)
const amount = (max: number, label: string) =>
  z
    .number({ error: `${label} חייב להיות מספר` })
    .min(0, { error: `${label} לא יכול להיות שלילי` })
    .max(max, { error: `${label} גבוה מדי` })
const guests = (min: number) =>
  z
    .number({ error: 'מספר האורחים חייב להיות מספר' })
    .int({ error: 'מספר האורחים חייב להיות מספר שלם' })
    .min(min, { error: 'מספר האורחים נמוך מדי' })
    .max(MAX_GUESTS, { error: 'מספר האורחים גבוה מדי' })
/** סכום שיכול להגיע כמספר או כמחרוזת מספרית. */
const numericAmount = z.union([amount(MAX_BOOKING_TOTAL, 'הסכום'), z.string().regex(/^\d+(\.\d+)?$/, { error: 'סכום לא תקין' })])

export const BOOKING_STATUSES = ['confirmed', 'new', 'request', 'inquiry', 'cancelled', 'black'] as const
const statusField = z.enum(BOOKING_STATUSES, { error: 'סטטוס הזמנה לא מוכר' })

const invoiceItemSchema = z.strictObject({
  description: text(200).optional(),
  amount: numericAmount.optional(),
  total: numericAmount.optional(),
  qty: z.number().int().min(1).max(1000).optional(),
  type: text(30).optional(),
})

const stayIsOrdered = (stay: { arrival?: string; departure?: string }) =>
  !stay.arrival || !stay.departure || stay.arrival < stay.departure
const STAY_ORDER_ERROR = { error: 'תאריך היציאה חייב להיות אחרי תאריך ההגעה' }

const newBookingSchema = z
  .strictObject({
    arrival: isoDate,
    departure: isoDate,
    firstName: text(100).optional(),
    lastName: text(100).optional(),
    status: statusField.optional(),
    notes: text(5000).optional(),
    numAdult: guests(1).optional(),
    numChild: guests(0).optional(),
    mobile: phoneField.optional(),
    phone: phoneField.optional(),
    email: text(254).optional(),
    address: text(200).optional(),
    city: text(100).optional(),
    postcode: text(20).optional(),
    country: text(100).optional(),
    price: numericAmount.optional(),
    invoice: z.array(invoiceItemSchema).max(50, { error: 'יותר מדי שורות חשבונית' }).optional(),
    cleaningCost: amount(MAX_CLEANING_COST, 'עלות הניקיון').optional(),
    cleanerCost: amount(MAX_CLEANING_COST, 'עלות הניקיון').optional(),
    hasCleaning: z.boolean().optional(),
    cleanerName: text(100).optional(),
  })
  .refine(stayIsOrdered, STAY_ORDER_ERROR)

const newBookingsSchema = z
  .array(newBookingSchema, { error: 'מבנה הבקשה לא תקין' })
  .min(1, { error: 'לא נשלחה הזמנה' })
  .max(MAX_BOOKINGS_PER_REQUEST, { error: 'יותר מדי הזמנות בבקשה אחת' })

const createEnvelopeSchema = z.strictObject({
  bookings: z.unknown(),
  sendWhatsApp: z.boolean().optional(),
  roomId: looseIdField,
})

const updateBookingSchema = z
  .strictObject({
    bookingId: bookingIdField,
    /** נשלח מהמסך אבל לא בשימוש: הנכס נקבע תמיד מהחשבון. */
    propertyId: looseIdField,
    roomId: looseIdField,
    arrival: isoDate.optional(),
    departure: isoDate.optional(),
    firstName: text(100).optional(),
    lastName: text(100).optional(),
    mobile: phoneField.optional(),
    phone: phoneField.optional(),
    email: text(254).optional(),
    numAdult: guests(1).optional(),
    numChild: guests(0).optional(),
    notes: text(5000).optional(),
    status: statusField.optional(),
    price: amount(MAX_BOOKING_TOTAL, 'המחיר').optional(),
    cleaningCost: amount(MAX_CLEANING_COST, 'עלות הניקיון').optional(),
    hasCleaning: z.boolean().optional(),
    cleanerName: text(100).optional(),
    /** סימון מהמסך להזמנת ערוץ. לא נשלח ל-Beds24. */
    isChannelBooking: z.boolean().optional(),
  })
  .refine(stayIsOrdered, STAY_ORDER_ERROR)

const cancelBookingSchema = z.strictObject({
  bookingId: bookingIdField,
  /** השדות הבאים מגיעים מהמסך לצורך יומן והודעה בלבד. הנכס והחדר נלקחים מההזמנה עצמה. */
  source: text(100).nullish(),
  propertyId: looseIdField,
  roomId: looseIdField,
  arrival: text(30).nullish(),
  departure: text(30).nullish(),
  guestName: text(200).nullish(),
  guestPhone: phoneField.nullish(),
})

export type NewBookingInput = z.infer<typeof newBookingSchema>
export type BookingUpdateInput = z.infer<typeof updateBookingSchema>
export type BookingCancelInput = z.infer<typeof cancelBookingSchema>

export interface CreateBookingRequest {
  bookings: NewBookingInput[]
  sendWhatsApp: boolean
  roomId: string | number | null | undefined
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

function describeIssue(issue: z.core.$ZodIssue): string {
  return issue.code === 'unrecognized_keys' ? `שדה לא מורשה: ${issue.keys.join(', ')}` : issue.message
}

function toParsed<T>(result: z.ZodSafeParseResult<T>): Parsed<T> {
  if (result.success) return { ok: true, value: result.data }
  const issue = result.error.issues[0]
  return { ok: false, error: issue ? `${INVALID_BODY_MESSAGE}: ${describeIssue(issue)}` : INVALID_BODY_MESSAGE }
}

const isEnvelope = (body: unknown): body is Record<string, unknown> =>
  !!body && typeof body === 'object' && !Array.isArray(body) && 'bookings' in body

/**
 * גוף בקשת יצירה: `{ bookings, sendWhatsApp?, roomId? }`, או בפורמט הישן — הזמנה אחת או מערך הזמנות.
 * מחזיר תמיד מערך בדוק.
 */
export function parseCreateBookingBody(body: unknown): Parsed<CreateBookingRequest> {
  let envelope: z.infer<typeof createEnvelopeSchema> = { bookings: body }
  if (isEnvelope(body)) {
    const parsedEnvelope = toParsed(createEnvelopeSchema.safeParse(body))
    if (!parsedEnvelope.ok) return parsedEnvelope
    envelope = parsedEnvelope.value
  }
  const items = Array.isArray(envelope.bookings) ? envelope.bookings : [envelope.bookings]
  const parsedItems = toParsed(newBookingsSchema.safeParse(items))
  if (!parsedItems.ok) return parsedItems
  return {
    ok: true,
    value: { bookings: parsedItems.value, sendWhatsApp: envelope.sendWhatsApp ?? true, roomId: envelope.roomId },
  }
}

export function parseUpdateBookingBody(body: unknown): Parsed<BookingUpdateInput> {
  return toParsed(updateBookingSchema.safeParse(body))
}

export function parseCancelBookingBody(body: unknown): Parsed<BookingCancelInput> {
  return toParsed(cancelBookingSchema.safeParse(body))
}
