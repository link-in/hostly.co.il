/**
 * Live Availability — Direct Beds24 Fetch
 *
 * Fetches per-room availability and pricing directly from the Beds24 API
 * on every request, with no Supabase caching layer.
 *
 * Used by /api/public/calendar when the operator prefers always-fresh data.
 */

import { fetchWithTokenRefresh } from '@/lib/beds24/tokenManager'
import { effectiveNumAvail, parseBeds24Calendar, priceForGuests } from '@/lib/beds24/calendar'
import { fetchBookedNights } from '@/lib/beds24/bookedNights'
import type { AvailabilityRow, CachedAvailability } from './cache'

const BEDS24_BASE_URL = process.env.BEDS24_API_BASE_URL ?? 'https://api.beds24.com/v2'

interface DayRow {
	date: string
	price: number
	available: boolean
	minStay: number
}

/** Days with a price for `numGuest` guests; a day without a price is not offered. */
function daysFromCalendar( data: unknown, numGuest: number ): DayRow[] {
	return parseBeds24Calendar( data ).flatMap( ( day ): DayRow[] => {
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
		const calUrl = new URL( `${ BEDS24_BASE_URL }/inventory/rooms/calendar` )
		if ( propertyId ) calUrl.searchParams.set( 'propertyId', propertyId )
		calUrl.searchParams.set( 'roomId', roomId )
		calUrl.searchParams.set( 'startDate', from )
		calUrl.searchParams.set( 'endDate', to )
		calUrl.searchParams.set( 'includePrices', '1' )
		calUrl.searchParams.set( 'includeNumAvail', '1' )
		calUrl.searchParams.set( 'includeOverrides', '1' )
		// Without this Beds24 omits minStay and every night would show a one-night minimum.
		calUrl.searchParams.set( 'includeMinStay', '1' )

		console.log( `[LiveAvail] Fetching calendar: ${ calUrl.toString() }` )

		const calResponse = await fetchWithTokenRefresh(
			calUrl.toString(),
			{ headers: { 'content-type': 'application/json' } },
			{ accessToken, refreshToken },
			userId,
		)

		if ( ! calResponse.ok ) {
			const errBody = await calResponse.text().catch( () => '(unreadable)' )
			console.error(
				`[LiveAvail] /inventory/rooms/calendar returned ${ calResponse.status } — body: ${ errBody }`,
			)
			return null
		}

		const calData: unknown = await calResponse.json()

		// ── Parse calendar ──────────────────────────────────────────────────
		console.log( '[LiveAvail] Raw calendar response:', JSON.stringify( calData ).slice( 0, 500 ) )
		const days = daysFromCalendar( calData, numGuest )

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
			baseUrl: BEDS24_BASE_URL,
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
