/**
 * Reading the Beds24 room calendar through the shared client, so every reader
 * asks for the same fields (prices, units, overrides, minimum stay).
 */
import { callBeds24, type Beds24CallContext, type Beds24Failure } from '@/lib/beds24/client'
import { parseBeds24Calendar, type CalendarDay } from '@/lib/beds24/calendar'

export const CALENDAR_PATH = '/inventory/rooms/calendar'

export interface CalendarQuery {
  propertyId?: string
  roomId?: string
  startDate: string
  endDate: string
  /** Beds24 `includeAvailability` (some readers ask for it). */
  includeAvailability?: string
}

export function calendarQuery(query: CalendarQuery): Record<string, string | undefined> {
  return {
    propertyId: query.propertyId || undefined,
    roomId: query.roomId || undefined,
    startDate: query.startDate,
    endDate: query.endDate,
    includePrices: '1',
    includeNumAvail: '1',
    includeOverrides: '1',
    // Without this Beds24 omits minStay and every night would read as a one-night minimum.
    includeMinStay: '1',
    includeAvailability: query.includeAvailability,
  }
}

export type CalendarResult = { ok: true; days: CalendarDay[]; raw: unknown } | Beds24Failure

export async function fetchCalendarDays(ctx: Beds24CallContext, query: CalendarQuery): Promise<CalendarResult> {
  const result = await callBeds24(ctx, { method: 'GET', path: CALENDAR_PATH, query: calendarQuery(query) })
  return result.ok ? { ok: true, days: parseBeds24Calendar(result.data), raw: result.data } : result
}
