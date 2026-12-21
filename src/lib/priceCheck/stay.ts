/**
 * The stay a price check is made for: dates and guests, validated once for
 * every price-check route.
 */
import { z } from 'zod'
import { expandStayNights, parseIsoDate } from '@/lib/dates/isoDate'

export const MAX_STAY_NIGHTS = 30
export const MAX_ADULTS = 16
export const MAX_CHILDREN = 10

const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'תאריך חייב להיות בתבנית YYYY-MM-DD')
  .refine((value) => parseIsoDate(value) !== undefined, 'תאריך לא קיים')

export const stayQuerySchema = z
  .object({
    checkIn: isoDay,
    checkOut: isoDay,
    adults: z.coerce.number().int().min(1, 'נדרש לפחות מבוגר אחד').max(MAX_ADULTS).default(2),
    children: z.coerce.number().int().min(0).max(MAX_CHILDREN).default(0),
  })
  .superRefine((stay, ctx) => {
    if (stay.checkOut <= stay.checkIn) {
      ctx.addIssue({ code: 'custom', path: ['checkOut'], message: 'תאריך היציאה חייב להיות אחרי תאריך הכניסה' })
      return
    }
    if (expandStayNights(stay.checkIn, stay.checkOut).length > MAX_STAY_NIGHTS) {
      ctx.addIssue({ code: 'custom', path: ['checkOut'], message: `אפשר לבדוק שהייה של עד ${MAX_STAY_NIGHTS} לילות` })
    }
  })

export type StayQuery = z.infer<typeof stayQuerySchema>

/** The nights of the stay: check-in up to, but not including, check-out. */
export const stayNights = (stay: Pick<StayQuery, 'checkIn' | 'checkOut'>): string[] =>
  expandStayNights(stay.checkIn, stay.checkOut)

export const totalGuests = (stay: Pick<StayQuery, 'adults' | 'children'>): number => stay.adults + stay.children

/** First validation message, for a 400 response. */
export function firstIssueMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'הבקשה אינה תקינה'
}
