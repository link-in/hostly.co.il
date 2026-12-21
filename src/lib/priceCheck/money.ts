/**
 * Reading prices out of text copied from a booking site. Only shekel amounts
 * are accepted: a price in another currency is never shown as if it were ₪.
 */

/** Direction marks the sites wrap around numbers in Hebrew pages. */
const BIDI_MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g

export function cleanSiteText(text: string | null | undefined): string {
  return (text ?? '').replace(BIDI_MARKS, '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()
}

const AMOUNT = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?`
const SHEKEL_AMOUNT = new RegExp(String.raw`(?:₪\s*(${AMOUNT}))|(?:(${AMOUNT})\s*₪)`)
const FOREIGN_CURRENCY = /[$€£]|\b(?:USD|EUR|GBP)\b/

export function parseAmount(text: string): number | null {
  const value = Number(text.replace(/,/g, ''))
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** The first shekel amount in the text ("1,400 ₪" or "₪1,400"), or null. */
export function parseShekels(text: string | null | undefined): number | null {
  const match = SHEKEL_AMOUNT.exec(cleanSiteText(text))
  return match ? parseAmount(match[1] ?? match[2]) : null
}

export function mentionsForeignCurrency(text: string | null | undefined): boolean {
  return FOREIGN_CURRENCY.test(cleanSiteText(text))
}

/** The pattern of one amount, for building site-specific expressions. */
export const AMOUNT_PATTERN = AMOUNT
