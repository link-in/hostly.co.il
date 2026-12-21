/**
 * The nights a room is taken by bookings, from Beds24 `GET /bookings`.
 * One implementation for the availability cache and the live public calendar.
 */
import { callBeds24 } from '@/lib/beds24/client'
import { isCancelledBookingStatus } from '@/lib/bookings/normalizer'
import { expandStayNights } from '@/lib/dates/isoDate'

type Rec = Record<string, unknown>

const str = (record: Rec, keys: string[]): string | undefined => {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value !== '') return value
    if (typeof value === 'number') return String(value)
  }
  return undefined
}

/**
 * Pure: the occupied nights of every booking that is not cancelled.
 * A stay occupies its arrival night up to, but not including, the departure day,
 * which stays free for the next arrival.
 */
export function bookedNightsFromBookings(json: unknown): Set<string> {
  const root = json && typeof json === 'object' && !Array.isArray(json) ? (json as Rec) : null
  const bookings: unknown[] = Array.isArray(json) ? json : Array.isArray(root?.data) ? (root.data as unknown[]) : []
  const nights = new Set<string>()

  for (const raw of bookings) {
    if (!raw || typeof raw !== 'object') continue
    const booking = raw as Rec
    if (isCancelledBookingStatus(str(booking, ['status']) ?? '')) continue

    const arrival = str(booking, ['firstNight', 'arrival', 'checkIn', 'startDate'])
    const departure = str(booking, ['lastNight', 'departure', 'checkOut', 'endDate'])
    if (!arrival || !departure) continue
    for (const night of expandStayNights(arrival.slice(0, 10), departure.slice(0, 10))) nights.add(night)
  }
  return nights
}

export interface BookedNightsQuery {
  propertyId?: string
  roomId: string
  startDate: string
  endDate: string
  /** The user's own tokens; without them the master account tokens are used. */
  tokens?: { accessToken: string; refreshToken: string }
  userId: string
  /** Prefix for log lines, e.g. `[AvailabilityCache]`. */
  logTag: string
}

/**
 * Fetch the bookings that overlap the window and return their occupied nights.
 * Never throws: on any failure it logs and returns an empty set, so the caller
 * still shows the calendar (without the booking overlay).
 */
export async function fetchBookedNights(query: BookedNightsQuery): Promise<Set<string>> {
  const { propertyId, roomId, startDate, endDate, tokens, userId, logTag } = query
  const result = await callBeds24(
    { userId, tokens, source: 'availability.bookedNights' },
    {
      method: 'GET',
      path: '/bookings',
      // arrivalFrom/To + departureFrom/To capture every booking that overlaps the
      // window, not only those that arrive inside it.
      query: { propertyId, roomId, arrivalFrom: startDate, departureFrom: startDate, arrivalTo: endDate, departureTo: endDate },
    },
  )
  if (!result.ok) {
    console.warn(`${logTag} /bookings failed (${result.status}: ${result.error}) — skipping booking overlay`)
    return new Set()
  }
  const nights = bookedNightsFromBookings(result.data)
  console.log(`${logTag} ${nights.size} nights blocked by bookings for room ${roomId}`)
  return nights
}
