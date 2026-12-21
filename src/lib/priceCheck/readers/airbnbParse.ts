/**
 * Turns the text of Airbnb's booking box into a reading.
 *
 * The box repeats the dates and the guests it priced. A price is accepted only
 * when those match the stay that was asked for and the amount is in shekels.
 */
import { AMOUNT_PATTERN, cleanSiteText, mentionsForeignCurrency, parseAmount } from '../money'
import { totalGuests, type StayQuery } from '../stay'
import type { SiteParse } from './siteParse'

const TOTAL_PATTERNS = [
  new RegExp(String.raw`(${AMOUNT_PATTERN})\s*₪\s*סה"כ`),
  new RegExp(String.raw`₪\s*(${AMOUNT_PATTERN})\s*סה"כ`),
  new RegExp(String.raw`₪\s*(${AMOUNT_PATTERN})\s*total`, 'i'),
  new RegExp(String.raw`(${AMOUNT_PATTERN})\s*₪\s*total`, 'i'),
]
const SHOWN_DATE = String.raw`(\d{1,2})\.(\d{1,2})\.(\d{4})`
const CHECK_IN = new RegExp(String.raw`צ'ק-אין\s*${SHOWN_DATE}`)
const CHECK_OUT = new RegExp(String.raw`צ'ק-אאוט\s*${SHOWN_DATE}`)
const GUESTS = /אורחים\s*(\d+)\s*אורחים/
const MIN_STAY = /משך השהייה המינימלי הוא \d+ לילות/
const DATES_TAKEN = /התאריכים האלה לא זמינים/
const NO_PRICE_YET = /הוסיפו תאריכים/

const failed = (message: string): SiteParse => ({ status: 'failed', total: null, priceText: null, message })
const unavailable = (message: string): SiteParse => ({ status: 'unavailable', total: null, priceText: null, message })

function shownIsoDate(text: string, pattern: RegExp): string | null {
  const match = pattern.exec(text)
  return match ? `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}` : null
}

/** A mismatch between what the box priced and what was asked for, or null when they agree. */
function stayMismatch(text: string, stay: StayQuery): string | null {
  const checkIn = shownIsoDate(text, CHECK_IN)
  const checkOut = shownIsoDate(text, CHECK_OUT)
  if ((checkIn && checkIn !== stay.checkIn) || (checkOut && checkOut !== stay.checkOut)) {
    return 'Airbnb הציג תאריכים אחרים מאלה שנבדקו, ולכן המחיר לא נלקח.'
  }
  const guests = GUESTS.exec(text)
  if (guests && Number(guests[1]) !== totalGuests(stay)) {
    return `Airbnb חישב מחיר ל-${guests[1]} אורחים ולא למספר שנבדק, ולכן המחיר לא נלקח.`
  }
  return null
}

function readTotal(text: string): { total: number; priceText: string } | null {
  for (const pattern of TOTAL_PATTERNS) {
    const match = pattern.exec(text)
    const total = match ? parseAmount(match[1]) : null
    if (match && total !== null) return { total, priceText: match[0] }
  }
  return null
}

export function parseAirbnbBookingBox(rawText: string | null | undefined, stay: StayQuery): SiteParse {
  const text = cleanSiteText(rawText)
  if (!text) return failed('אזור ההזמנה לא נמצא בעמוד של Airbnb.')

  const mismatch = stayMismatch(text, stay)
  if (mismatch) return failed(mismatch)

  const price = readTotal(text)
  if (price) return { status: 'read', total: price.total, priceText: price.priceText, message: null }

  const minStay = MIN_STAY.exec(text)
  if (minStay) return unavailable(`Airbnb: ${minStay[0]}.`)
  if (DATES_TAKEN.test(text)) return unavailable('Airbnb: התאריכים האלה לא זמינים.')
  if (mentionsForeignCurrency(text)) return failed('Airbnb הציג מחיר במטבע שאינו שקל, ולכן המחיר לא נלקח.')
  if (NO_PRICE_YET.test(text)) return unavailable('Airbnb לא הציג מחיר לתאריכים האלה.')
  return failed('לא זוהה מחיר באזור ההזמנה של Airbnb.')
}
