/**
 * Turns what was collected from a Booking.com property page into a reading.
 *
 * Booking can list several priced options for one stay. The lowest is the
 * headline price (what a guest sees first) and all of them are kept.
 */
import { cleanSiteText, mentionsForeignCurrency, parseAmount, parseShekels } from '../money'
import { totalGuests, type StayQuery } from '../stay'
import type { ChannelOffer } from '../types'
import { addVat } from '../vat'
import type { SiteParse } from './siteParse'

export interface BookingRowSnapshot {
  /** The price cell text, e.g. "1,400 ₪". */
  price: string
  /** The note under the price, e.g. "כולל מסים וחיובים" or "+252 ₪ מסים וחיובים". */
  taxes: string
  /** Booking's own number for charges that are not in the price, when the row carries one. */
  excludedCharges: string | null
  roomName: string
  occupancy: string
  /** Booking's id of the rate, "<room>_<rate>_<guests>_…". The third part is how many guests the rate is for. */
  blockId: string | null
  /** Booking itself marked the row as a rate for fewer guests than were searched. It does not always do so. */
  markedForFewerGuests: boolean
}

export interface BookingPageSnapshot {
  finalUrl: string
  rows: BookingRowSnapshot[]
  /** The country Booking priced the page for ("il", "us"), as the page itself states it. */
  guestCountry: string | null
  /** Booking's "no availability" notice, when shown. */
  noAvailabilityText: string | null
  /** The page never got past the site's visitor check. */
  challenged: boolean
}

const MAX_OFFERS = 6
const MAX_MESSAGE_LENGTH = 160
const NOT_FOR_PARTY = 'לא למספר האורחים שנבדק'

const failed = (message: string): SiteParse => ({ status: 'failed', total: null, priceText: null, message })

interface PricedRow {
  row: BookingRowSnapshot
  price: number
}

function keptStay(finalUrl: string, stay: StayQuery): boolean {
  try {
    const params = new URL(finalUrl).searchParams
    return params.get('checkin') === stay.checkIn && params.get('checkout') === stay.checkOut
  } catch {
    return false
  }
}

function excludedCharges(row: BookingRowSnapshot): number | null {
  const fromAttribute = row.excludedCharges ? parseAmount(row.excludedCharges.trim()) : null
  if (fromAttribute !== null && fromAttribute > 0) return fromAttribute
  return parseShekels(row.taxes)
}

const ISRAELI_PROPERTY = /\/hotel\/il\//
const TAXES_INCLUDED = /^כולל/

/**
 * Booking prices an Israeli property without VAT for a visitor from abroad, and
 * does not say so next to the price. Nothing is added when the visitor is in
 * Israel or unknown, or when the site itself accounts for the taxes.
 */
function priceWithVat({ row, price }: PricedRow, page: BookingPageSnapshot): number | null {
  const isForeignVisitor = page.guestCountry !== null && page.guestCountry !== 'il'
  if (!isForeignVisitor || !ISRAELI_PROPERTY.test(page.finalUrl)) return null
  if (TAXES_INCLUDED.test(cleanSiteText(row.taxes)) || excludedCharges(row) !== null) return null
  return addVat(price)
}

/** Booking's occupancy text carries a literal "<br>" and a leading "+" before the children. */
function cleanOccupancy(text: string): string {
  return cleanSiteText(text.replace(/<br\s*\/?>/gi, ', '))
    .replace(/^\+\s*/, '')
    .replace(/\s+,/g, ',')
}

function rateGuests(blockId: string | null): number | null {
  const part = blockId?.split('_')[2] ?? ''
  const guests = /^\d+$/.test(part) ? Number(part) : 0
  return guests > 0 ? guests : null
}

/**
 * Booking lists one rate per number of guests, and the cheaper rates for fewer
 * guests stay on the page. Only a rate for the whole party is the guest's price.
 */
function fitsParty(row: BookingRowSnapshot, stay: StayQuery): boolean {
  if (row.markedForFewerGuests) return false
  const guests = rateGuests(row.blockId)
  return guests === null || guests >= totalGuests(stay)
}

function offerLabel(row: BookingRowSnapshot, fits: boolean): string {
  const parts = [cleanSiteText(row.roomName), cleanOccupancy(row.occupancy), fits ? '' : NOT_FOR_PARTY]
  return parts.filter(Boolean).join(' · ') || 'אפשרות'
}

/** The rates for the searched party first, then the rates for fewer guests. */
function toOffers(fitting: readonly PricedRow[], others: readonly PricedRow[]): ChannelOffer[] {
  const label = (fits: boolean) => ({ row, price }: PricedRow) => ({ label: offerLabel(row, fits), price })
  return [...fitting.map(label(true)), ...others.map(label(false))].slice(0, MAX_OFFERS)
}

function shortNotice(text: string): string {
  const clean = cleanSiteText(text)
  return clean.length > MAX_MESSAGE_LENGTH ? `${clean.slice(0, MAX_MESSAGE_LENGTH)}…` : clean
}

export function parseBookingPage(snapshot: BookingPageSnapshot, stay: StayQuery): SiteParse {
  if (snapshot.challenged) {
    return { status: 'blocked', total: null, priceText: null, message: 'Booking לא הציג את העמוד לקורא האוטומטי.' }
  }
  if (!keptStay(snapshot.finalUrl, stay)) {
    return failed('Booking פתח את העמוד בלי התאריכים שנבדקו, ולכן המחיר לא נלקח.')
  }

  const priced = snapshot.rows
    .map((row) => ({ row, price: parseShekels(row.price) }))
    .filter((entry): entry is PricedRow => entry.price !== null && entry.price > 0)
    .sort((a, b) => a.price - b.price)

  const fitting = priced.filter((entry) => fitsParty(entry.row, stay))
  const others = priced.filter((entry) => !fitsParty(entry.row, stay))

  if (fitting.length > 0) {
    const [cheapest] = fitting
    const distinctPrices = new Set(fitting.map((entry) => entry.price)).size
    return {
      status: 'read',
      total: cheapest.price,
      priceText: cleanSiteText(cheapest.row.price),
      totalWithVat: priceWithVat(cheapest, snapshot),
      extraCharges: excludedCharges(cheapest.row),
      extraText: cleanSiteText(cheapest.row.taxes) || null,
      offers: toOffers(fitting, others),
      message: distinctPrices > 1 ? `Booking מציג ${distinctPrices} מחירים שונים לשהייה. מוצג הנמוך מביניהם.` : null,
    }
  }
  if (others.length > 0) {
    return {
      status: 'unavailable',
      total: null,
      priceText: null,
      offers: toOffers([], others),
      message: 'Booking מציג מחירים רק למספר אורחים קטן יותר, ולא למספר האורחים שנבדק.',
    }
  }

  if (snapshot.rows.some((row) => mentionsForeignCurrency(row.price))) {
    return failed('Booking הציג מחיר במטבע שאינו שקל, ולכן המחיר לא נלקח.')
  }
  if (snapshot.noAvailabilityText) {
    return { status: 'unavailable', total: null, priceText: null, message: `Booking: ${shortNotice(snapshot.noAvailabilityText)}` }
  }
  return failed('לא זוהה מחיר בעמוד של Booking.')
}
