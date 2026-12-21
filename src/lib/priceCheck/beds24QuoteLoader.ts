/**
 * Loads the Beds24 side of a price check: calendar nights, booked nights and
 * Beds24's own offer for the stay. Read-only, through the shared client.
 */
import { fetchBookedNights } from '@/lib/beds24/bookedNights'
import { fetchCalendarDays } from '@/lib/beds24/calendarApi'
import { callBeds24, type Beds24CallContext } from '@/lib/beds24/client'
import { addIsoDays } from '@/lib/dates/isoDate'
import { resolveBeds24Tokens } from '@/lib/onboarding/tokens'
import { buildBeds24Quote, failedBeds24Quote, offerPriceFromResponse } from './beds24Quote'
import type { StayQuery } from './stay'
import type { Beds24Quote } from './types'

export const OFFERS_PATH = '/inventory/rooms/offers'

export interface Beds24QuoteRequest {
  userId: string
  propertyId: string | undefined
  roomId: string
  stay: StayQuery
}

const failureMessage = (what: string, status: number) => `לא ניתן לקרוא את ${what} מ-Beds24 (קוד ${status}).`

export async function loadBeds24Quote({ userId, propertyId, roomId, stay }: Beds24QuoteRequest): Promise<Beds24Quote> {
  const tokens = await resolveBeds24Tokens(userId)
  const ctx: Beds24CallContext = { userId, tokens, source: 'priceCheck.quote' }
  const lastNight = addIsoDays(stay.checkOut, -1) ?? stay.checkIn

  // One call after the other, so an expired token is refreshed once and not by parallel calls.
  const calendar = await fetchCalendarDays(ctx, { propertyId, roomId, startDate: stay.checkIn, endDate: lastNight })
  if (!calendar.ok) return failedBeds24Quote(failureMessage('לוח המחירים', calendar.status))

  const bookedNights = await fetchBookedNights({
    propertyId,
    roomId,
    startDate: stay.checkIn,
    endDate: stay.checkOut,
    tokens,
    userId,
    logTag: '[PriceCheck]',
  })

  const offers = await callBeds24(ctx, {
    method: 'GET',
    path: OFFERS_PATH,
    query: {
      propertyId,
      roomId,
      arrival: stay.checkIn,
      departure: stay.checkOut,
      numAdults: stay.adults,
      numChildren: stay.children,
    },
  })
  if (!offers.ok) return failedBeds24Quote(failureMessage('הצעת המחיר', offers.status))

  return buildBeds24Quote({
    stay,
    days: calendar.days.filter((day) => day.roomId === null || day.roomId === roomId),
    bookedNights,
    offerPrice: offerPriceFromResponse(offers.data, roomId),
  })
}
