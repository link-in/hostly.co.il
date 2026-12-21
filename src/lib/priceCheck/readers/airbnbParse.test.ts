import { describe, expect, it } from 'vitest'
import type { StayQuery } from '../stay'
import { parseAirbnbBookingBox } from './airbnbParse'

const stay: StayQuery = { checkIn: '2027-01-10', checkOut: '2027-01-12', adults: 2, children: 0 }

/** The booking box as the Hebrew site renders it, direction marks included. */
const box = (body: string, dates = "צ'ק-אין 10.1.2027 צ'ק-אאוט 12.1.2027", guests = 'אורחים 2 אורחים') =>
  `מציאה אמיתית! הנכס הזה בדרך כלל תפוס ${body} ${dates} ${guests} הזמנה עדיין לא תחויבו בתשלום`

const PRICE = '\u2068\u200f1,400 \u200f₪\u2069 סה"כ \u2068\u200f1,400 \u200f₪\u2069 סה"כ'

describe('parseAirbnbBookingBox', () => {
  it('reads the total the site shows for the stay', () => {
    expect(parseAirbnbBookingBox(box(PRICE), stay)).toEqual({ status: 'read', total: 1400, priceText: '1,400 ₪ סה"כ', message: null })
  })

  it('takes the price next to the word total, not a crossed-out price before it', () => {
    const discounted = '\u20681,600 ₪\u2069 \u20681,400 ₪\u2069 סה"כ'
    expect(parseAirbnbBookingBox(box(discounted), stay).total).toBe(1400)
  })

  it('does not mistake the "0 ₪ today" line for the total', () => {
    const text = box(`${PRICE}`, undefined, 'אורחים 2 אורחים \u2068\u200f0 \u200f₪\u2069 היום · ביטול ללא קנס עד 9 בינואר')
    expect(parseAirbnbBookingBox(text, stay).total).toBe(1400)
  })

  it('reads the English layout as well', () => {
    expect(parseAirbnbBookingBox('₪1,400 total Check-in 1/10/2027', stay).total).toBe(1400)
  })

  it('reports the minimum-stay notice as unavailable, with the site wording', () => {
    const result = parseAirbnbBookingBox(
      "הוסיפו תאריכים להצגת מחירים צ'ק-אין 10.1.2027 צ'ק-אאוט 11.1.2027 אורחים 2 אורחים משך השהייה המינימלי הוא 2 לילות שינוי התאריכים",
      { ...stay, checkOut: '2027-01-11' },
    )
    expect(result).toMatchObject({ status: 'unavailable', total: null })
    expect(result.message).toContain('משך השהייה המינימלי הוא 2 לילות')
  })

  it('reports taken dates as unavailable', () => {
    const result = parseAirbnbBookingBox(
      "הוסיפו תאריכים להצגת מחירים צ'ק-אין 10.1.2027 צ'ק-אאוט 12.1.2027 אורחים 2 אורחים התאריכים האלה לא זמינים שינוי התאריכים",
      stay,
    )
    expect(result).toMatchObject({ status: 'unavailable', total: null })
  })

  it('refuses a price the site worked out for other dates', () => {
    const result = parseAirbnbBookingBox(box(PRICE, "צ'ק-אין 11.1.2027 צ'ק-אאוט 13.1.2027"), stay)
    expect(result).toMatchObject({ status: 'failed', total: null })
    expect(result.message).toContain('תאריכים אחרים')
  })

  it('refuses a price the site worked out for another number of guests', () => {
    const result = parseAirbnbBookingBox(box(PRICE, undefined, 'אורחים 2 אורחים'), { ...stay, adults: 4 })
    expect(result).toMatchObject({ status: 'failed', total: null })
  })

  it('counts children as guests when checking the guest number', () => {
    const result = parseAirbnbBookingBox(box(PRICE, undefined, 'אורחים 3 אורחים'), { ...stay, children: 1 })
    expect(result.status).toBe('read')
  })

  it('refuses a price in another currency instead of showing it as shekels', () => {
    const result = parseAirbnbBookingBox(box('$380 סה"כ'), stay)
    expect(result).toMatchObject({ status: 'failed', total: null })
    expect(result.message).toContain('מטבע')
  })

  it.each([[''], [null], [undefined]])('fails when the booking box is missing (%s)', (text) => {
    expect(parseAirbnbBookingBox(text, stay)).toMatchObject({ status: 'failed', total: null })
  })

  it('fails on a box with no recognisable price', () => {
    expect(parseAirbnbBookingBox('טוען…', stay)).toMatchObject({ status: 'failed', total: null })
  })
})
