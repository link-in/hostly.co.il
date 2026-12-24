/**
 * Wording and tones for the price-check page, kept out of the components.
 */
import { parseIsoDate } from '@/lib/dates/isoDate'
import type { PriceComparison, PriceVerdict, RunSummary } from '../comparison'
import type { Beds24QuoteStatus, ChannelId, ChannelReading, ChannelReadStatus, ReadingSource } from '../types'
import { VAT_PERCENT } from '../vat'

export type Tone = 'good' | 'bad' | 'warn' | 'neutral'

export const CHANNEL_NAMES: Record<ChannelId, string> = {
  airbnb: 'Airbnb',
  booking: 'Booking.com',
  direct: 'האתר הישיר',
}

export const READ_STATUS_LABELS: Record<ChannelReadStatus, string> = {
  read: 'נקרא מהאתר',
  unavailable: 'האתר לא מציע את השהייה',
  blocked: 'האתר חסם את הקריאה',
  not_configured: 'לא הוגדר קישור',
  failed: 'הקריאה נכשלה',
}

export const READ_STATUS_TONES: Record<ChannelReadStatus, Tone> = {
  read: 'good',
  unavailable: 'warn',
  blocked: 'bad',
  not_configured: 'neutral',
  failed: 'bad',
}

export const QUOTE_STATUS_TONES: Record<Beds24QuoteStatus, Tone> = {
  bookable: 'good',
  closed: 'warn',
  min_stay: 'warn',
  no_price: 'warn',
  no_offer: 'warn',
  error: 'bad',
}

export interface RunHeadline {
  tone: Tone
  text: string
}

/** One line that sums up the whole check. */
export function runHeadline(summary: RunSummary, isRunning: boolean): RunHeadline {
  if (isRunning) return { tone: 'neutral', text: 'קוראים את המחירים מהאתרים…' }
  if (summary.mismatches > 0) {
    const count = summary.mismatches === 1 ? 'ערוץ אחד אינו תואם' : `${summary.mismatches} ערוצים אינם תואמים`
    return { tone: 'bad', text: `${count} ל-Beds24. הפרטים בכרטיסים למטה.` }
  }
  if (summary.unknown === 0) return { tone: 'good', text: 'כל הערוצים תואמים ל-Beds24.' }
  if (summary.agreements === 0) return { tone: 'warn', text: 'אף ערוץ לא הושווה. הפרטים בכרטיסים למטה.' }
  const unknown = summary.unknown === 1 ? 'ערוץ אחד לא הושווה' : `-${summary.unknown} ערוצים לא הושוו`
  return { tone: 'warn', text: `הערוצים שנקראו תואמים ל-Beds24, ו${unknown}.` }
}

const SOURCE_LABELS: Record<ReadingSource, string> = {
  browser: 'נקרא מעמוד הנכס באתר, כפי שאורח רואה אותו',
  site_data: 'התקבל מהאתר הישיר עצמו, כפי שהוא עונה לאורח',
  demo: 'נתוני הדגמה',
}

const NOT_READ_STATUSES: readonly ChannelReadStatus[] = ['failed', 'blocked', 'not_configured']

/** Where the price came from, or that there was no reading: a failed attempt must not say "read from the site". */
export function sourceLabel(reading: Pick<ChannelReading, 'source' | 'status' | 'totalWithVat'>): string {
  if (NOT_READ_STATUSES.includes(reading.status)) return 'לא נקרא מהאתר'
  return reading.totalWithVat === null ? SOURCE_LABELS[reading.source] : 'נקרא מעמוד הנכס באתר, כפי שגולש מחו"ל רואה אותו'
}

const PRICE_CAPTIONS: Record<ChannelReadStatus, string> = {
  read: 'המחיר שהאתר מציג לכל השהייה',
  unavailable: 'האתר אינו מציג מחיר לשהייה',
  blocked: 'המחיר לא נקרא מהאתר',
  not_configured: 'המחיר לא נקרא מהאתר',
  failed: 'המחיר לא נקרא מהאתר',
}

/** What the large number on the card is. */
export function priceCaption(reading: Pick<ChannelReading, 'status' | 'totalWithVat'>): string {
  return reading.totalWithVat === null ? PRICE_CAPTIONS[reading.status] : 'ללא מע"מ, כפי שהאתר מציג לגולש מחו"ל'
}

/** The price a guest in Israel is expected to see, marked as our own calculation. */
export function vatLine(reading: Pick<ChannelReading, 'totalWithVat'>): string | null {
  if (reading.totalWithVat === null) return null
  return `עם ${VAT_PERCENT}% מע"מ: ${formatShekels(reading.totalWithVat)}. זה חישוב שלנו, והוא המחיר שמושווה.`
}

export const QUOTE_STATUS_LABELS: Record<Beds24QuoteStatus, string> = {
  bookable: 'ניתן להזמנה',
  closed: 'סגור או תפוס',
  min_stay: 'פחות ממינימום הלילות',
  no_price: 'חסר מחיר',
  no_offer: 'אין הצעת מחיר',
  error: 'הקריאה מ-Beds24 נכשלה',
}

/** The same currency style as the rest of the dashboard; agorot only when the amount has them. */
const shekels = new Intl.NumberFormat('he-IL', {
  style: 'currency',
  currency: 'ILS',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

export const formatShekels = (amount: number): string => shekels.format(amount)

const VERDICT_TONES: Record<PriceVerdict, Tone> = {
  match: 'good',
  site_higher: 'bad',
  site_lower: 'bad',
  site_closed: 'bad',
  site_open: 'bad',
  both_closed: 'neutral',
  no_comparison: 'neutral',
}

export const verdictTone = (verdict: PriceVerdict): Tone => VERDICT_TONES[verdict]

export function verdictLabel({ verdict, difference, differencePercent }: PriceComparison): string {
  const percent = differencePercent === null ? '' : ` (${Math.abs(differencePercent)}%)`
  switch (verdict) {
    case 'match':
      return 'תואם למחיר ב-Beds24'
    case 'site_higher':
      return `גבוה ב-${formatShekels(Math.abs(difference ?? 0))}${percent} מהמחיר ב-Beds24`
    case 'site_lower':
      return `נמוך ב-${formatShekels(Math.abs(difference ?? 0))}${percent} מהמחיר ב-Beds24`
    case 'site_closed':
      return 'האתר לא מציע את השהייה, אבל ב-Beds24 היא פתוחה להזמנה'
    case 'site_open':
      return 'האתר מציע את השהייה, אבל ב-Beds24 היא אינה ניתנת להזמנה'
    case 'both_closed':
      return 'תואם: השהייה אינה מוצעת גם ב-Beds24'
    default:
      return 'אין השוואה'
  }
}

const dayMonth = new Intl.DateTimeFormat('he-IL', { weekday: 'short', day: 'numeric', month: 'short' })
const clock = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit' })

/** "יום א׳, 10 בינו׳" for an ISO day, or the value itself when it is not a date. */
export function formatDay(iso: string): string {
  const date = parseIsoDate(iso)
  return date ? dayMonth.format(date) : iso
}

export function formatClock(isoTimestamp: string): string {
  const date = new Date(isoTimestamp)
  return Number.isNaN(date.getTime()) ? '' : clock.format(date)
}

export function nightsLabel(nights: number): string {
  return nights === 1 ? 'לילה אחד' : `${nights} לילות`
}

export function guestsLabel(adults: number, children: number): string {
  const adultsPart = adults === 1 ? 'מבוגר אחד' : `${adults} מבוגרים`
  if (children === 0) return adultsPart
  return `${adultsPart}, ${children === 1 ? 'ילד אחד' : `${children} ילדים`}`
}
