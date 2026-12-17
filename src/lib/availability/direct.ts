/**
 * Live Availability — Direct Beds24 Fetch
 *
 * Fetches per-room availability and pricing directly from the Beds24 API
 * on every request, with no Supabase caching layer.
 *
 * Used by /api/public/calendar when the operator prefers always-fresh data.
 */

import { effectiveNumAvail, priceForGuests, type CalendarDay } from '@/lib/beds24/calendar'
import { fetchCalendarDays } from '@/lib/beds24/calendarApi'
import { fetchBookedNights } from '@/lib/beds24/bookedNights'
import type { AvailabilityRow, CachedAvailability } from './cache'

interface DayRow {
	date: string
	price: number
	available: boolean
	minStay: number
}

/** Days with a price for `numGuest` guests; a day without a price is not offered. */
function daysFromCalendar( calendarDays: CalendarDay[], numGuest: number ): DayRow[] {
	return calendarDays.flatMap( ( day ): DayRow[] => {
		const price = priceForGuests( day, numGuest )
		return price === undefined
			? []
			: [ { date: day.date, price, available: effectiveNumAvail( day ) > 0, minStay: day.minStay ?? 1 } ]
	} )
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface LiveFetchParams {
	userId: string
	propertyId: string
	roomId: string
	from: string          // YYYY-MM-DD
	to: string            // YYYY-MM-DD
	accessToken: string
	refreshToken: string
	numGuest?: number
}

/**
 * Fetch live availability directly from Beds24, bypassing any cache.
 * Returns the same shape as `getAvailability()` from cache.ts.
 */
export async function fetchLiveAvailability(
	params: LiveFetchParams,
): Promise<CachedAvailability | null> {
	const {
		userId, propertyId, roomId,
		from, to,
		accessToken, refreshToken,
		numGuest = 1,
	} = params

	try {
		// ── Fetch calendar from Beds24 ──────────────────────────────────────
		const calendar = await fetchCalendarDays(
			{ userId, tokens: { accessToken, refreshToken }, source: 'availability.live' },
			{ propertyId, roomId, startDate: from, endDate: to },
		)

		if ( ! calendar.ok ) {
			console.error( `[LiveAvail] /inventory/rooms/calendar returned ${ calendar.status } — ${ calendar.error }` )
			return null
		}

		// ── Parse calendar ──────────────────────────────────────────────────
		const days = daysFromCalendar( calendar.days, numGuest )

		if ( days.length === 0 ) {
			console.warn(
				'[LiveAvail] Calendar has 0 pricing days for room',
				roomId,
				'— no pricing rules configured in Beds24 for this date range.',
			)
			// Return an empty (but valid) availability response rather than null.
			// An empty calendar means no dates are priced/open in Beds24,
			// not that the request itself failed.
			return {
				roomId,
				propertyId,
				cachedAt: new Date().toISOString(),
				availability: [],
			}
		}

		// ── Fetch blocked dates (bookings) ──────────────────────────────────
		const blockedDates = await fetchBookedNights( {
			propertyId,
			roomId,
			startDate: from,
			endDate: to,
			tokens: { accessToken, refreshToken },
			userId,
			logTag: '[LiveAvail]',
		} )

		// ── Merge: override availability for booked nights ──────────────────
		const availability: AvailabilityRow[] = days.map( ( day ) => ( {
			date: day.date,
			price: day.price,
			available: day.available && ! blockedDates.has( day.date ),
			minStay: day.minStay,
		} ) )

		return {
			roomId,
			propertyId,
			cachedAt: new Date().toISOString(),
			availability,
		}
	} catch ( err ) {
		console.error( '[LiveAvail] Unexpected error:', err instanceof Error ? err.message : err )
		return null
	}
}
