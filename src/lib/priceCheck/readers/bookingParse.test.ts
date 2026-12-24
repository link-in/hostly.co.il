import { describe, expect, it } from 'vitest'
import type { StayQuery } from '../stay'
import { parseBookingPage, type BookingPageSnapshot, type BookingRowSnapshot } from './bookingParse'

const stay: StayQuery = { checkIn: '2027-01-10', checkOut: '2027-01-12', adults: 2, children: 0 }
const URL_WITH_STAY =
  'https://www.booking.com/hotel/il/some-place.he.html?checkin=2027-01-10&checkout=2027-01-12&group_adults=2&selected_currency=ILS'

const row = (overrides: Partial<BookingRowSnapshot> = {}): BookingRowSnapshot => ({
  price: '\n1,400 ₪\n',
  taxes: 'כולל מסים וחיובים',
  excludedCharges: null,
  roomName: 'בית נופש',
  occupancy: 'מספר מקסימלי של אנשים: 2',
  blockId: '1001_2002_2_0_0',
  markedForFewerGuests: false,
  ...overrides,
})

const page = (overrides: Partial<BookingPageSnapshot> = {}): BookingPageSnapshot => ({
  finalUrl: URL_WITH_STAY,
  rows: [row()],
  guestCountry: 'il',
  noAvailabilityText: null,
  challenged: false,
  ...overrides,
})

describe('parseBookingPage', () => {
  it('reads the price of the stay', () => {
    const result = parseBookingPage(page(), stay)
    expect(result).toMatchObject({
      status: 'read',
      total: 1400,
      priceText: '1,400 ₪',
      extraCharges: null,
      extraText: 'כולל מסים וחיובים',
      message: null,
    })
    expect(result.offers).toEqual([{ label: 'בית נופש · מספר מקסימלי של אנשים: 2', price: 1400 }])
  })

  it('reports charges the site adds on top of the price, from the note under it', () => {
    const result = parseBookingPage(page({ rows: [row({ taxes: '+252 ₪ מסים וחיובים' })] }), stay)
    expect(result.extraCharges).toBe(252)
  })

  it("prefers Booking's own number for the added charges", () => {
    const result = parseBookingPage(page({ rows: [row({ taxes: '+252 ₪ מסים וחיובים', excludedCharges: '252.4' })] }), stay)
    expect(result.extraCharges).toBe(252.4)
  })

  describe('a visitor from abroad, who sees the price without VAT', () => {
    const rows = [row({ price: '1,187 ₪', taxes: '' })]

    it('keeps the price the site shows and works out the price with VAT beside it', () => {
      const result = parseBookingPage(page({ rows, guestCountry: 'us' }), stay)
      expect(result).toMatchObject({ status: 'read', total: 1187, priceText: '1,187 ₪', totalWithVat: 1401 })
    })

    it.each([['il'], [null]])('adds nothing when the visitor country is %s', (guestCountry) => {
      expect(parseBookingPage(page({ rows, guestCountry }), stay).totalWithVat).toBeNull()
    })

    it.each(['כולל מסים וחיובים', '+252 ₪ מסים וחיובים'])('adds nothing when the site accounts for the taxes (%s)', (taxes) => {
      const result = parseBookingPage(page({ rows: [row({ taxes })], guestCountry: 'us' }), stay)
      expect(result.totalWithVat).toBeNull()
    })

    it('adds nothing for a property outside Israel', () => {
      const finalUrl = URL_WITH_STAY.replace('/hotel/il/', '/hotel/gr/')
      expect(parseBookingPage(page({ rows, guestCountry: 'us', finalUrl }), stay).totalWithVat).toBeNull()
    })
  })

  it('shows the lowest of several prices and says there are several', () => {
    const rows = [row({ price: '1,600 ₪', roomName: 'גמיש' }), row({ price: '1,400 ₪', roomName: 'ללא החזר' })]
    const result = parseBookingPage(page({ rows }), stay)
    expect(result.total).toBe(1400)
    expect(result.offers?.map((offer) => offer.price)).toEqual([1400, 1600])
    expect(result.message).toContain('2')
  })

  describe('rates for fewer guests than were searched', () => {
    // Booking lists one rate per number of guests; the cheaper rates for fewer guests stay on the page.
    const rows = [
      row({ price: '2,700 ₪', roomName: 'דירה', occupancy: ' מקסימום מבוגרים: 2 <br> מקסימום ילדים: 2 ', blockId: '1001_2002_4_0_0' }),
      row({ price: '2,400 ₪', roomName: '', occupancy: 'מקסימום מבוגרים: 3', blockId: '1001_2002_3_0_0' }),
      row({ price: '2,100 ₪', roomName: '', occupancy: 'מקסימום מבוגרים: 2', blockId: '1001_2002_2_0_0' }),
    ]
    const family: StayQuery = { ...stay, children: 2 }

    it('takes the price of the searched party, not the lowest price on the page', () => {
      const result = parseBookingPage(page({ rows }), family)
      expect(result).toMatchObject({ status: 'read', total: 2700, priceText: '2,700 ₪', message: null })
    })

    it('takes the lowest rate that covers the party', () => {
      expect(parseBookingPage(page({ rows }), { ...stay, adults: 3 }).total).toBe(2400)
      expect(parseBookingPage(page({ rows }), stay).total).toBe(2100)
    })

    it("follows Booking's own mark on a rate for fewer guests", () => {
      const marked = [row({ price: '1,600 ₪' }), row({ price: '1,400 ₪', markedForFewerGuests: true })]
      expect(parseBookingPage(page({ rows: marked }), stay).total).toBe(1600)
    })

    it('accepts a rate whose number of guests is not known', () => {
      const unknown = [row({ blockId: null }), row({ price: '1,500 ₪', blockId: 'not-a-block-id' })]
      expect(parseBookingPage(page({ rows: unknown }), family)).toMatchObject({ status: 'read', total: 1400 })
    })

    it('keeps the other rates as marked options, after the one that applies', () => {
      expect(parseBookingPage(page({ rows }), family).offers).toEqual([
        { label: 'דירה · מקסימום מבוגרים: 2, מקסימום ילדים: 2', price: 2700 },
        { label: 'מקסימום מבוגרים: 2 · לא למספר האורחים שנבדק', price: 2100 },
        { label: 'מקסימום מבוגרים: 3 · לא למספר האורחים שנבדק', price: 2400 },
      ])
    })

    it('shows no price when the page only has rates for fewer guests', () => {
      const result = parseBookingPage(page({ rows }), { ...stay, adults: 6 })
      expect(result).toMatchObject({ status: 'unavailable', total: null, priceText: null })
      expect(result.message).toContain('מספר אורחים קטן יותר')
      expect(result.offers).toHaveLength(3)
    })
  })

  it('reports a stay below the minimum stay as unavailable, with the reason Booking gives', () => {
    const result = parseBookingPage(
      page({ rows: [], noAvailabilityText: 'השהייה שלכם צריכה להיות באורך של 2 לילות לפחות, כדי שתוכלו להזמין את התאריכים שבחרתם' }),
      stay,
    )
    expect(result).toMatchObject({ status: 'unavailable', total: null })
    expect(result.message).toContain('2 לילות לפחות')
  })

  it('refuses a page that lost the dates (Booking then shows no real prices)', () => {
    const result = parseBookingPage(page({ finalUrl: 'https://www.booking.com/hotel/il/some-place.he.html' }), stay)
    expect(result).toMatchObject({ status: 'failed', total: null })
    expect(result.message).toContain('תאריכים')
  })

  it('refuses a page opened for other dates', () => {
    const otherDates = URL_WITH_STAY.replace('checkin=2027-01-10', 'checkin=2027-01-09')
    expect(parseBookingPage(page({ finalUrl: otherDates }), stay).status).toBe('failed')
  })

  it("reports Booking's no-availability notice as unavailable", () => {
    const result = parseBookingPage(
      page({ rows: [], noAvailabilityText: "אין לנו זמינות כאן בין התאריכים יום א', 10 בינואר 2027 ל-יום ג', 12 בינואר 2027" }),
      stay,
    )
    expect(result).toMatchObject({ status: 'unavailable', total: null })
    expect(result.message).toContain('אין לנו זמינות')
  })

  it('cuts a very long notice', () => {
    const result = parseBookingPage(page({ rows: [], noAvailabilityText: 'אין זמינות '.repeat(60) }), stay)
    expect(result.message!.length).toBeLessThan(190)
  })

  it('refuses a price in another currency instead of showing it as shekels', () => {
    const result = parseBookingPage(page({ rows: [row({ price: 'US$380' })] }), stay)
    expect(result).toMatchObject({ status: 'failed', total: null })
    expect(result.message).toContain('מטבע')
  })

  it('reports a page that never got past the visitor check as blocked', () => {
    expect(parseBookingPage(page({ rows: [], challenged: true }), stay)).toMatchObject({ status: 'blocked', total: null })
  })

  it('fails when the page has neither prices nor a notice', () => {
    expect(parseBookingPage(page({ rows: [] }), stay)).toMatchObject({ status: 'failed', total: null })
  })
})
