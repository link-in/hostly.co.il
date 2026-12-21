/**
 * The price the direct booking site shows for a stay, worked out from the same
 * nightly data and with the same functions the site's booking widget uses.
 */
import { indexRates, isNightUnavailable, quoteStay, type NightlyRate } from '@/lib/landingBuilder/availability/nightlyRates'
import { stayNights, totalGuests, type StayQuery } from '../stay'
import type { SiteParse } from './siteParse'

const unavailable = (message: string): SiteParse => ({ status: 'unavailable', total: null, priceText: null, message })

export function quoteDirectSite(nights: readonly NightlyRate[] | null, stay: StayQuery): SiteParse {
  if (!nights || nights.length === 0) {
    return { status: 'failed', total: null, priceText: null, message: 'נתוני הזמינות של האתר הישיר לא נטענו.' }
  }
  const rates = indexRates(nights)
  if (stayNights(stay).some((night) => isNightUnavailable(rates, night))) {
    return unavailable('האתר הישיר מציג לפחות לילה אחד בשהייה כלא זמין.')
  }

  const quote = quoteStay(rates, { checkIn: stay.checkIn, checkOut: stay.checkOut })
  if (!quote.meetsMinStay) return unavailable(`האתר הישיר דורש מינימום ${quote.minStay} לילות בתאריכים האלה.`)
  if (quote.total === null) {
    return { status: 'failed', total: null, priceText: null, message: 'לאתר הישיר חסר מחיר לאחד הלילות.' }
  }

  return {
    status: 'read',
    total: quote.total,
    priceText: null,
    message:
      totalGuests(stay) > 1
        ? 'האתר הישיר מציג מחיר לפי לילות בלבד, ואינו מוסיף תשלום לפי מספר האורחים.'
        : null,
  }
}
