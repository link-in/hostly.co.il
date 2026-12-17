/**
 * Calendar dates as `YYYY-MM-DD` strings, built from LOCAL date components.
 *
 * Never use `new Date('2026-07-12')` + `toISOString()` for calendar dates: the
 * string is parsed as UTC midnight, and on a server east or west of UTC the
 * day shifts by one. Everything here parses and formats with local fields.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/

/** Format a Date as a local `YYYY-MM-DD` (no UTC conversion). */
export function toIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Parse the date part of an ISO string (`2026-07-12` or `2026-07-12T10:00:00Z`)
 * as local midnight. Returns undefined for anything that is not a real date.
 */
export function parseIsoDate(value: string): Date | undefined {
  const match = ISO_DATE.exec(value)
  if (!match) return undefined
  const [, y, m, d] = match.map(Number)
  const date = new Date(y, m - 1, d)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : undefined
}

export function addIsoDays(iso: string, days: number): string | undefined {
  const date = parseIsoDate(iso)
  if (!date) return undefined
  date.setDate(date.getDate() + days)
  return toIsoDate(date)
}

/** Every date from `from` to `to`, both included. Empty when either is not a date or `to` is before `from`. */
export function expandIsoDateRange(from: string, to: string): string[] {
  const cursor = parseIsoDate(from)
  const end = parseIsoDate(to)
  if (!cursor || !end) return []
  const dates: string[] = []
  while (cursor <= end) {
    dates.push(toIsoDate(cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return dates
}

/** The nights of a stay: from check-in up to, but not including, check-out. */
export function expandStayNights(checkIn: string, checkOut: string): string[] {
  const lastNight = addIsoDays(checkOut, -1)
  return lastNight ? expandIsoDateRange(checkIn, lastNight) : []
}

/** From today to `months` months ahead, as local dates. */
export function buildHorizonRange(months: number, today: Date = new Date()): { startDate: string; endDate: string } {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const end = new Date(start)
  end.setMonth(end.getMonth() + months)
  return { startDate: toIsoDate(start), endDate: toIsoDate(end) }
}
