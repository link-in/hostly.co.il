/**
 * Manual date-blocking helpers for the Beds24 rooms calendar route.
 *
 * Beds24's `GET /inventory/rooms/calendar` endpoint never returns `numAvail`
 * (it only returns price overrides), so we persist manual block/unblock
 * actions ourselves in Supabase `availability_cache` and overlay them onto
 * every GET response. This module isolates that logic so it can be unit
 * tested without spinning up the Next.js route handler.
 */
import { createServiceRoleClient } from '@/lib/supabase/server'

export interface PriceEntry {
  date: string
  price: number
  roomId: string | null
  numAvail: number
}

interface CalendarPayloadEntry {
  from?: string
  to?: string
  numAvail?: number
  price1?: number
  minStay?: number
  override?: string
}

interface RoomsPostItem {
  roomId?: number
  propertyId?: number
  calendar?: unknown[]
}

interface AvailabilityCacheRow {
  user_id: string
  room_id: string
  property_id: string
  date: string
  num_avail: number
  price: number
  min_stay: number
  cached_at: string
  is_manual_block: boolean
}

/** Overlay numAvail from Supabase availability_cache onto a prices array. */
export async function overlayAvailabilityCache(
  prices: PriceEntry[],
  userId: string | undefined,
  roomId: string | undefined,
): Promise<PriceEntry[]> {
  if (!userId || !roomId) return prices
  try {
    const supabase = createServiceRoleClient()
    const { data: cacheRows } = await supabase
      .from('availability_cache')
      .select('date, num_avail')
      .eq('user_id', userId)
      .eq('room_id', roomId)

    if (!cacheRows?.length) return prices

    const cacheMap: Record<string, { numAvail: number; isManualBlock?: boolean }> = {}
    cacheRows.forEach((row) => {
      cacheMap[row.date] = {
        numAvail: row.num_avail,
        isManualBlock: (row as { is_manual_block?: boolean }).is_manual_block,
      }
    })

    // Apply cache numAvail to existing price entries
    // CRITICAL: If Beds24 already reported the date as blocked (numAvail <= 0), NEVER unblock it!
    // Real Beds24 closures (blackout, bookings, 0 units) take precedence over stale cache rows.
    const overlaid = prices.map((p) => {
      if (p.numAvail <= 0) {
        return { ...p, numAvail: 0 }
      }
      const cached = cacheMap[p.date]
      if (cached && (cached.numAvail <= 0 || cached.isManualBlock === true)) {
        return { ...p, numAvail: 0 }
      }
      return p
    })

    // Also inject blocked dates from cache that have no price entry in Beds24
    const pricesDates = new Set(overlaid.map((p) => p.date))
    cacheRows.forEach((row) => {
      const isBlocked = row.num_avail === 0 || (row as { is_manual_block?: boolean }).is_manual_block === true
      if (isBlocked && !pricesDates.has(row.date)) {
        overlaid.push({ date: row.date, price: 0, roomId, numAvail: 0 })
      }
    })

    return overlaid
  } catch (err) {
    console.warn('[rooms GET] availability_cache overlay failed (non-fatal):', err)
    return prices
  }
}

/**
 * Parse a `calendar[].from`/`to` date range into individual `YYYY-MM-DD`
 * strings, using LOCAL date components (not `new Date(str).toISOString()`)
 * to avoid UTC-vs-local-timezone off-by-one errors — e.g. a server running
 * in UTC+3 parsing "2026-07-12" as UTC midnight would otherwise roll back
 * to "2026-07-11" once converted through `toISOString()`.
 */
export function expandDateRangeLocal(from: string, to: string): string[] {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  const cursor = new Date(fy, fm - 1, fd)
  const endDate = new Date(ty, tm - 1, td)

  const dates: string[] = []
  while (cursor <= endDate) {
    const y = cursor.getFullYear()
    const m = String(cursor.getMonth() + 1).padStart(2, '0')
    const d = String(cursor.getDate()).padStart(2, '0')
    dates.push(`${y}-${m}-${d}`)
    cursor.setDate(cursor.getDate() + 1)
  }
  return dates
}

/**
 * Build the availability_cache rows implied by a normalized POST payload,
 * grouped by roomId. Pure function — no I/O — so it's trivially unit testable.
 */
export function buildCacheRowsFromPayload(
  normalizedPayload: unknown,
  userId: string,
  defaultRoomId: string | undefined,
  propertyId: string | undefined,
  now: string = new Date().toISOString(),
): Record<string, AvailabilityCacheRow[]> {
  const items = Array.isArray(normalizedPayload) ? normalizedPayload : [normalizedPayload]
  const byRoom: Record<string, AvailabilityCacheRow[]> = {}

  for (const item of items) {
    const it = item as RoomsPostItem
    const itemRoomId = String(it.roomId ?? defaultRoomId ?? '')
    const itemPropId = String(it.propertyId ?? propertyId ?? '')
    if (!itemRoomId || !it.calendar?.length) continue

    if (!byRoom[itemRoomId]) byRoom[itemRoomId] = []

    for (const entry of it.calendar) {
      const e = entry as CalendarPayloadEntry
      if (!e.from || (e.numAvail === undefined && !e.override)) continue

      const isManualBlock = e.override === 'blackout' || e.numAvail === 0
      const effectiveNumAvail = isManualBlock ? 0 : (e.numAvail ?? 1)

      const dates = expandDateRangeLocal(e.from, e.to ?? e.from)
      for (const date of dates) {
        byRoom[itemRoomId].push({
          user_id: userId,
          room_id: itemRoomId,
          property_id: itemPropId,
          date,
          num_avail: effectiveNumAvail,
          price: e.price1 ?? 0,
          min_stay: e.minStay ?? 1,
          cached_at: now,
          is_manual_block: isManualBlock,
        })
      }
    }
  }

  return byRoom
}

/** The cache columns a calendar entry actually set. A field the entry did not send is left out, so it is never overwritten. */
export interface CacheFieldUpdate {
  num_avail?: number
  is_manual_block?: boolean
  price?: number
  min_stay?: number
}

export interface CacheUpdateGroup {
  fields: CacheFieldUpdate
  dates: string[]
}

function fieldsFromEntry(e: CalendarPayloadEntry): CacheFieldUpdate {
  const fields: CacheFieldUpdate = {}
  if (e.numAvail !== undefined || e.override) {
    const isManualBlock = e.override === 'blackout' || e.numAvail === 0
    fields.num_avail = isManualBlock ? 0 : (e.numAvail ?? 1)
    fields.is_manual_block = isManualBlock
  }
  if (typeof e.price1 === 'number' && e.price1 > 0) fields.price = e.price1
  if (typeof e.minStay === 'number' && e.minStay >= 1) fields.min_stay = e.minStay
  return fields
}

/**
 * The updates a POST payload implies for rows that are already cached, grouped per room and
 * then by identical field values, so each group is one UPDATE. Pure function — no I/O.
 * Unlike `buildCacheRowsFromPayload`, a pure price/minStay entry counts too: it updates the
 * cached price and minimum stay without touching availability.
 */
export function buildCacheUpdatesFromPayload(
  normalizedPayload: unknown,
  defaultRoomId: string | undefined,
): Record<string, CacheUpdateGroup[]> {
  const items = Array.isArray(normalizedPayload) ? normalizedPayload : [normalizedPayload]
  const byRoom: Record<string, Map<string, CacheUpdateGroup>> = {}

  for (const item of items) {
    const it = item as RoomsPostItem
    const roomId = String(it.roomId ?? defaultRoomId ?? '')
    if (!roomId || !it.calendar?.length) continue
    const groups = (byRoom[roomId] ??= new Map())

    for (const entry of it.calendar) {
      const e = entry as CalendarPayloadEntry
      if (!e.from) continue
      const fields = fieldsFromEntry(e)
      if (Object.keys(fields).length === 0) continue

      const key = JSON.stringify(fields)
      const group = groups.get(key) ?? { fields, dates: [] }
      group.dates.push(...expandDateRangeLocal(e.from, e.to ?? e.from))
      groups.set(key, group)
    }
  }

  return Object.fromEntries(Object.entries(byRoom).map(([roomId, groups]) => [roomId, [...groups.values()]]))
}

/**
 * Mirror a successful calendar POST into availability_cache, so the next GET and the
 * public booking site show the new availability, price and minimum stay without
 * waiting for a full refresh from Beds24.
 * - Rows already cached: only the fields the payload set are updated.
 * - Dates not cached yet: inserted only when the payload sets availability.
 */
export async function writeCacheAvailability(
  normalizedPayload: unknown,
  userId: string,
  defaultRoomId: string | undefined,
  propertyId: string | undefined,
): Promise<void> {
  try {
    const now = new Date().toISOString()
    const supabase = createServiceRoleClient()

    for (const [roomId, groups] of Object.entries(buildCacheUpdatesFromPayload(normalizedPayload, defaultRoomId))) {
      for (const { fields, dates } of groups) {
        await supabase
          .from('availability_cache')
          .update({ ...fields, cached_at: now })
          .eq('user_id', userId)
          .eq('room_id', roomId)
          .in('date', dates)
      }
    }

    const insertRows = buildCacheRowsFromPayload(normalizedPayload, userId, defaultRoomId, propertyId, now)
    for (const rows of Object.values(insertRows)) {
      if (!rows.length) continue
      await supabase
        .from('availability_cache')
        .upsert(rows, { onConflict: 'user_id,room_id,date', ignoreDuplicates: true })
    }
  } catch (err) {
    console.warn('[rooms POST] availability_cache write failed (non-fatal):', err)
  }
}
