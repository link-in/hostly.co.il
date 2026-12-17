/**
 * Availability Cache Service
 *
 * Stores per-room, per-date pricing & availability data fetched from Beds24
 * into Supabase. The cache is refreshed on Beds24 webhook events.
 *
 * Scoped per user (tenant) so Beds24 room IDs that happen to be identical
 * across different accounts never collide.
 */

import { createServiceRoleClient } from '@/lib/supabase/server'
import { effectiveNumAvail, priceForGuests, type CalendarDay, type PricesByGuest } from '@/lib/beds24/calendar'
import { fetchCalendarDays } from '@/lib/beds24/calendarApi'
import { fetchBookedNights } from '@/lib/beds24/bookedNights'
import { buildHorizonRange } from '@/lib/dates/isoDate'
import crypto from 'crypto'


// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface AvailabilityRow {
  date: string        // YYYY-MM-DD
  price: number       // price for the requested numGuest (or price1 as fallback)
  available: boolean  // num_avail > 0
  minStay: number
}

/** Raw per-guest-count prices as stored in the DB (price1…price6). */
export type { PricesByGuest }

export interface CachedAvailability {
  roomId: string
  propertyId: string
  cachedAt: string    // ISO timestamp of the most recent cache write
  availability: AvailabilityRow[]
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** How far ahead availability is cached (and bookable on published sites). */
export const CACHE_HORIZON_MONTHS = 12

interface FlatRow {
  date: string
  price: number      // price1 (base)
  prices: PricesByGuest
  numAvail: number
  minStay: number
}

/** Cache rows from the calendar days. A day without a price is not cached. */
function cacheRowsFromDays(days: CalendarDay[]): FlatRow[] {
  return days.flatMap((day): FlatRow[] =>
    day.price === undefined
      ? []
      : [{ date: day.date, price: day.price, prices: day.prices, numAvail: effectiveNumAvail(day), minStay: day.minStay ?? 1 }],
  )
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generate a new API key in the format `hst_live_<32 random hex chars>`.
 */
export function generateApiKey(): string {
  return `hst_live_${crypto.randomBytes(20).toString('hex')}`
}

/**
 * Fetch fresh calendar data from Beds24 for a specific room and write it into
 * `availability_cache`. Uses upsert so partial updates are safe.
 *
 * @param userId       Hostly user ID (tenant)
 * @param propertyId   Beds24 property ID
 * @param roomId       Beds24 room ID
 * @param accessToken  User's Beds24 access token
 * @param refreshToken User's Beds24 refresh token
 */
export async function refreshRoomCache(
  userId: string,
  propertyId: string,
  roomId: string,
  accessToken: string,
  refreshToken: string,
): Promise<{ upserted: number; error?: string }> {
  try {
    const { startDate, endDate } = buildHorizonRange(CACHE_HORIZON_MONTHS)

    const calendar = await fetchCalendarDays(
      { userId, tokens: { accessToken, refreshToken }, source: 'cache.refresh' },
      { propertyId, roomId, startDate, endDate, includeAvailability: '1' },
    )

    if (!calendar.ok) {
      console.error(`[AvailabilityCache] Beds24 error ${calendar.status}:`, calendar.error)
      return { upserted: 0, error: `Beds24 returned ${calendar.status}` }
    }

    const rows = cacheRowsFromDays(calendar.days)

    if (!rows.length) {
      console.warn(`[AvailabilityCache] No rows returned for room ${roomId}`)
      return { upserted: 0 }
    }

    // ── Overlay confirmed bookings so that booked nights show numAvail = 0 ──
    // The calendar endpoint may return numAvail = 1 even for booked dates when
    // "Auto Reduce Availability" is not enabled in Beds24.  Fetching the
    // actual bookings and zeroing those nights guarantees accuracy.
    const blockedDates = await fetchBookedNights({
      propertyId,
      roomId,
      startDate,
      endDate,
      tokens: { accessToken, refreshToken },
      userId,
      logTag: '[AvailabilityCache]',
    })

    const supabase = createServiceRoleClient()
    const now = new Date().toISOString()

    // ── Preserve manually-blocked dates ──────────────────────────────────────
    // Beds24 calendar GET never returns numAvail, so manually blocked dates
    // (written by writeCacheAvailability in the POST handler) would be reset
    // to 1 on every cache refresh.  We preserve them using the is_manual_block
    // flag which is set to true only when the owner explicitly blocks a date
    // from the dashboard UI.  This prevents cancelled bookings from being
    // misidentified as manual blocks and staying blocked indefinitely.
    const { data: existingCacheRows, error: manualBlockQueryError } = await supabase
      .from('availability_cache')
      .select('date, num_avail, is_manual_block')
      .eq('user_id', userId)
      .eq('room_id', roomId)
      .eq('num_avail', 0)

    let manuallyBlockedDates: Set<string>

    if ( manualBlockQueryError ) {
      // is_manual_block column not yet migrated — fall back to old heuristic
      // (any num_avail=0 row that is not a current booking block is treated as manual).
      // Run migration 006 to fix cancelled-booking ghost blocks permanently.
      console.warn( '[AvailabilityCache] is_manual_block column missing — using legacy manual-block heuristic. Run migration 006.' )
      const { data: fallbackRows } = await supabase
        .from( 'availability_cache' )
        .select( 'date' )
        .eq( 'user_id', userId )
        .eq( 'room_id', roomId )
        .eq( 'num_avail', 0 )
      manuallyBlockedDates = new Set(
        ( fallbackRows ?? [] ).filter( ( r ) => ! blockedDates.has( r.date ) ).map( ( r ) => r.date ),
      )
    } else {
      // New behaviour: only preserve dates the owner explicitly blocked via UI.
      manuallyBlockedDates = new Set(
        ( existingCacheRows ?? [] )
          .filter( ( r ) => ( r as { date: string; num_avail: number; is_manual_block?: boolean } ).is_manual_block === true )
          .map( ( r ) => r.date ),
      )
    }

    const upsertRowsBase = rows.map((row) => ({
      user_id: userId,
      room_id: roomId,
      property_id: propertyId,
      date: row.date,
      price: row.price,
      num_avail: blockedDates.has(row.date) ? 0
        : manuallyBlockedDates.has(row.date) ? 0
        : row.numAvail,
      min_stay: row.minStay,
      cached_at: now,
      is_manual_block: manuallyBlockedDates.has(row.date),
    }))

    const upsertRowsWithPrices = rows.map((row, i) => ({
      ...upsertRowsBase[i],
      prices: row.prices,
    }))

    // Try upsert with the `prices` column first; fall back without it if the
    // column hasn't been added yet (graceful migration path).
    let { error: dbError } = await supabase
      .from('availability_cache')
      .upsert(upsertRowsWithPrices, { onConflict: 'user_id,room_id,date' })

    if ( dbError && dbError.code === 'PGRST204' ) {
      // prices column doesn't exist yet — upsert without it
      console.warn( '[AvailabilityCache] `prices` column missing — upserting without it. Run migration to enable per-guest pricing.' );
      ( { error: dbError } = await supabase
        .from( 'availability_cache' )
        .upsert( upsertRowsBase, { onConflict: 'user_id,room_id,date' } ) )
    }

    if (dbError) {
      console.error('[AvailabilityCache] DB upsert error:', dbError)
      return { upserted: 0, error: dbError.message }
    }

    console.log(`[AvailabilityCache] Upserted ${upsertRowsBase.length} rows for room ${roomId}`)
    return { upserted: upsertRowsBase.length }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[AvailabilityCache] Unexpected error:', msg)
    return { upserted: 0, error: msg }
  }
}

/**
 * Read cached availability for a room from Supabase.
 * Scoped by user_id to prevent cross-tenant data leakage.
 */
export async function getAvailability(
  userId: string,
  roomId: string,
  from: string,
  to: string,
  numGuest = 1,
): Promise<CachedAvailability | null> {
  const supabase = createServiceRoleClient()

  // Include `prices` in select; older rows without it will have prices=null.
  const { data, error } = await supabase
    .from('availability_cache')
    .select('date, price, prices, num_avail, min_stay, cached_at, property_id')
    .eq('user_id', userId)
    .eq('room_id', roomId)
    .gte('date', from)
    .lte('date', to)
    .order('date', { ascending: true })

  if (error) {
    console.error('[AvailabilityCache] getAvailability error:', error)
    return null
  }

  if (!data || data.length === 0) return null

  const cachedAt = data.reduce((latest, row) => {
    return row.cached_at > latest ? row.cached_at : latest
  }, data[0].cached_at)

  return {
    roomId,
    propertyId: data[0].property_id,
    cachedAt,
    availability: data.map((row) => ({
      date: row.date,
      price: priceForGuests( { price: row.price, prices: ( row.prices as PricesByGuest | null ) ?? {} }, numGuest ) ?? row.price,
      available: row.num_avail > 0,
      minStay: row.min_stay ?? 1,
    })),
  }
}
