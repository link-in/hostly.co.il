/**
 * בעלות על הזמנה לפי מזהה: לפני עדכון או ביטול שולפים את ההזמנה מ-Beds24
 * ומוודאים שהיא בנכס של המשתמש ובאחד החדרים שלו. מזהה ההזמנה מגיע מהמסך,
 * ולכן אי אפשר לסמוך עליו בלי לבדוק למי ההזמנה שייכת.
 */
import { NextResponse } from 'next/server'
import type { DashboardScope } from '@/lib/auth/dashboardAccess'
import { fetchWithTokenRefresh } from '@/lib/beds24/tokenManager'

export interface BookingLocation {
  id: string
  propertyId: string
  roomId: string
}

export type OwnedBookingResult = { ok: true; booking: BookingLocation } | { ok: false; response: NextResponse }

export interface LoadOwnedBookingOptions {
  baseUrl: string
  scope: DashboardScope
  bookingId: string
  userTokens?: { accessToken: string; refreshToken: string }
  userId?: string
}

/** כל הסטטוסים, כדי שהשליפה תמצא את ההזמנה בכל מצב שהיא נמצאת בו. */
export const BOOKING_LOOKUP_STATUSES = ['confirmed', 'new', 'request', 'inquiry', 'cancelled', 'black'] as const

const NOT_FOUND_MESSAGE = 'ההזמנה לא נמצאה'
const FOREIGN_BOOKING_MESSAGE = 'ההזמנה אינה שייכת למשתמש'
const LOOKUP_FAILED_MESSAGE = 'לא ניתן לאמת את ההזמנה מול Beds24'

const idOf = (value: unknown): string | undefined =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() || undefined : undefined

/** Beds24 מחזיר `{ data: [...] }`; גרסאות ישנות ובדיקות מחזירות מערך ישר. */
function bookingRows(json: unknown): unknown[] {
  if (Array.isArray(json)) return json
  if (json && typeof json === 'object' && Array.isArray((json as { data?: unknown }).data)) {
    return (json as { data: unknown[] }).data
  }
  return []
}

/** מוצא בתשובת Beds24 את ההזמנה המבוקשת, עם הנכס והחדר שלה. */
export function findBookingLocation(json: unknown, bookingId: string): BookingLocation | null {
  for (const row of bookingRows(json)) {
    if (!row || typeof row !== 'object') continue
    const record = row as Record<string, unknown>
    if (idOf(record.id) !== bookingId) continue
    const propertyId = idOf(record.propertyId)
    const roomId = idOf(record.roomId)
    if (!propertyId || !roomId) return null
    return { id: bookingId, propertyId, roomId }
  }
  return null
}

/** ההזמנה שייכת למשתמש כשהיא בנכס שלו ובאחד החדרים שבחשבון שלו. */
export function isBookingOwnedBy(scope: DashboardScope, booking: BookingLocation): boolean {
  return !!scope.propertyId && booking.propertyId === scope.propertyId && scope.roomIds.includes(booking.roomId)
}

/**
 * שולף את ההזמנה ומחזיר את המיקום שלה רק אם היא של המשתמש.
 * הזמנה שלא נמצאה מחזירה 404, הזמנה של אחר מחזירה 403, ותקלה מול Beds24 מחזירה 502.
 */
export async function loadOwnedBooking(options: LoadOwnedBookingOptions): Promise<OwnedBookingResult> {
  const { baseUrl, scope, bookingId, userTokens, userId } = options
  const url = new URL(`${baseUrl}/bookings`)
  url.searchParams.set('id', bookingId)
  // בלי סינון מפורש Beds24 לא מחזיר בקשות ובירורים, ובדיוק אותם המסך מאשר ודוחה.
  for (const status of BOOKING_LOOKUP_STATUSES) url.searchParams.append('status', status)

  let json: unknown
  try {
    const response = await fetchWithTokenRefresh(url.toString(), {}, userTokens, userId)
    if (!response.ok) {
      console.error(`❌ Booking ownership lookup failed: HTTP ${response.status}`, { bookingId })
      return { ok: false, response: NextResponse.json({ error: LOOKUP_FAILED_MESSAGE }, { status: 502 }) }
    }
    json = await response.json()
  } catch (error) {
    console.error('❌ Booking ownership lookup threw:', error instanceof Error ? error.message : String(error))
    return { ok: false, response: NextResponse.json({ error: LOOKUP_FAILED_MESSAGE }, { status: 502 }) }
  }

  const booking = findBookingLocation(json, bookingId)
  if (!booking) {
    return { ok: false, response: NextResponse.json({ error: NOT_FOUND_MESSAGE, bookingId }, { status: 404 }) }
  }
  if (!isBookingOwnedBy(scope, booking)) {
    console.warn('⛔ Booking does not belong to the user', { bookingId, userId })
    return { ok: false, response: NextResponse.json({ error: FOREIGN_BOOKING_MESSAGE }, { status: 403 }) }
  }
  return { ok: true, booking }
}
