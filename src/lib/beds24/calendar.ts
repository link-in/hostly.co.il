/**
 * The one parser for Beds24 `GET /inventory/rooms/calendar`.
 *
 * It returns every day it can read, with every field it found, and decides
 * nothing: each caller keeps its own rule about which days to use (a cache
 * row needs a price, the dashboard keeps blocked days without one, the block
 * check only trusts days with explicit availability).
 *
 * Shapes it understands (all seen from Beds24 or in older code paths):
 *   { data: [ { roomId, calendar: [ { from, to, price1, numAvail, minStay, override } ] } ] }
 *   { data: [ { roomId, calendar: [ { rows: [ { date, price1, … } ] } ] } ] }
 *   { data: [ { roomId, calendar: [ { date, price1, … } ] } ] }   one entry per day
 *   { calendar: [ … ] }                                            no room wrapper
 *   [ { roomId, calendar: [ … ] } ]                                 bare array
 */
import { expandIsoDateRange, parseIsoDate, toIsoDate } from '@/lib/dates/isoDate'

/** Per-guest-count prices: `{ 1: price1, 2: price2, … }`. */
export type PricesByGuest = Partial<Record<1 | 2 | 3 | 4 | 5 | 6, number>>

export interface CalendarDay {
  date: string
  roomId: string | null
  /** price1 (or a generic `price` field). Undefined when the day has no price. */
  price?: number
  prices: PricesByGuest
  /** As Beds24 sent it. Undefined when the day carries no availability. */
  numAvail?: number
  /** Lower-cased, e.g. `blackout`. Undefined when absent or empty. */
  override?: string
  /** Undefined when Beds24 did not send it (the request lacked includeMinStay). */
  minStay?: number
}

const PRICE_KEYS = ['price', 'price1', 'rate', 'amount', 'basePrice']
const AVAIL_KEYS = ['numAvail', 'avail', 'available', 'availability', 'units']
const MIN_STAY_KEYS = ['minStay', 'minimumStay', 'min_stay']
const GUEST_COUNTS = [1, 2, 3, 4, 5, 6] as const

type Rec = Record<string, unknown>

const asRecord = (value: unknown): Rec | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : null

function getString(record: Rec | null, keys: string[]): string | undefined {
  if (!record) return undefined
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value !== '') return value
    if (typeof value === 'number') return String(value)
  }
  return undefined
}

function getNumber(record: Rec | null, keys: string[]): number | undefined {
  if (!record) return undefined
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string') {
      const parsed = Number.parseFloat(value)
      if (!Number.isNaN(parsed)) return parsed
    }
  }
  return undefined
}

/** price1, or a generic price key, or the first price inside a nested `prices` object or array. */
function extractPrice(entry: Rec): number | undefined {
  const direct = getNumber(entry, PRICE_KEYS)
  if (direct !== undefined) return direct
  const nested = entry.prices
  if (Array.isArray(nested)) {
    for (const item of nested) {
      const price = getNumber(asRecord(item), PRICE_KEYS)
      if (price !== undefined) return price
    }
    return undefined
  }
  return getNumber(asRecord(nested), PRICE_KEYS)
}

function extractPrices(entry: Rec, fallback: number | undefined): PricesByGuest {
  const prices: PricesByGuest = {}
  for (const count of GUEST_COUNTS) {
    const value = getNumber(entry, [`price${count}`])
    if (value !== undefined) prices[count] = value
  }
  if (Object.keys(prices).length === 0 && fallback !== undefined) prices[1] = fallback
  return prices
}

/** Normalise a date-ish string to `YYYY-MM-DD`, or undefined. */
function isoOf(value: string | undefined): string | undefined {
  if (!value) return undefined
  const date = parseIsoDate(value)
  return date ? toIsoDate(date) : undefined
}

function readEntry(entry: Rec, roomId: string | null): Omit<CalendarDay, 'date'> {
  const price = extractPrice(entry)
  const override = getString(entry, ['override'])?.toLowerCase()
  return {
    roomId,
    price,
    prices: extractPrices(entry, price),
    numAvail: getNumber(entry, AVAIL_KEYS),
    override: override || undefined,
    minStay: getNumber(entry, MIN_STAY_KEYS),
  }
}

function daysOfEntry(entry: Rec, roomId: string | null): CalendarDay[] {
  const rows = Array.isArray(entry.rows) ? entry.rows : []
  if (rows.length) {
    return rows.flatMap((raw) => {
      const row = asRecord(raw)
      const date = isoOf(getString(row, ['date', 'day', 'startDate']))
      return row && date ? [{ date, ...readEntry(row, roomId) }] : []
    })
  }

  const single = isoOf(getString(entry, ['date', 'day']))
  const from = isoOf(getString(entry, ['from', 'startDate'])) ?? single
  const to = isoOf(getString(entry, ['to', 'endDate'])) ?? from
  if (!from || !to) return []
  const fields = readEntry(entry, roomId)
  return expandIsoDateRange(from, to).map((date) => ({ date, ...fields }))
}

const looksLikeCalendarEntry = (record: Rec): boolean =>
  ['date', 'day', 'from', 'startDate', 'rows'].some((key) => key in record)

/** Parse a calendar response into one entry per room per day, in response order. */
export function parseBeds24Calendar(data: unknown): CalendarDay[] {
  const root = asRecord(data)
  const rooms: unknown[] = Array.isArray(root?.data)
    ? (root.data as unknown[])
    : Array.isArray(data)
      ? data
      : root?.calendar
        ? [{ calendar: root.calendar }]
        : []

  return rooms.flatMap((rawRoom) => {
    const room = asRecord(rawRoom)
    if (!room) return []
    const roomId = getString(room, ['roomId', 'id']) ?? null
    const entries = Array.isArray(room.calendar) ? room.calendar : looksLikeCalendarEntry(room) ? [room] : []
    return entries.flatMap((rawEntry) => {
      const entry = asRecord(rawEntry)
      if (!entry) return []
      const entryRoomId = roomId ?? getString(entry, ['roomId', 'calendarId', 'id']) ?? null
      return daysOfEntry(entry, entryRoomId)
    })
  })
}

/** Closed by Beds24: a blackout override, or zero (or fewer) units available. */
export function isClosedDay(day: Pick<CalendarDay, 'numAvail' | 'override'>): boolean {
  return day.override === 'blackout' || (day.numAvail !== undefined && day.numAvail <= 0)
}

/** The units to show: 0 when closed, otherwise what Beds24 sent, or 1 when it sent nothing. */
export function effectiveNumAvail(day: Pick<CalendarDay, 'numAvail' | 'override'>): number {
  return isClosedDay(day) ? 0 : (day.numAvail ?? 1)
}

/** True when the day says anything about availability (explicit units or an override). */
export function hasAvailabilityInfo(day: Pick<CalendarDay, 'numAvail' | 'override'>): boolean {
  return day.numAvail !== undefined || day.override !== undefined
}

/** The price for `numGuest` guests: price<n>, then the next lower count, down to price1. */
export function priceForGuests(day: Pick<CalendarDay, 'price' | 'prices'>, numGuest: number): number | undefined {
  for (let count = Math.min(Math.max(Math.floor(numGuest), 1), 6); count >= 1; count--) {
    const price = day.prices[count as 1 | 2 | 3 | 4 | 5 | 6]
    if (price !== undefined) return price
  }
  return day.price
}
