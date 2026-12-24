/**
 * Opens the Booking.com property page for the stay and collects the priced
 * rows, the way a guest who is not logged in sees them. Read-only.
 */
import type { Page } from 'playwright-core'
import type { StayQuery } from '../stay'
import { parseBookingPage, type BookingPageSnapshot } from './bookingParse'
import { withBrowserPage } from './browser'
import type { SiteParse } from './siteParse'

export const BOOKING_HOSTS = /^(www\.|m\.)?booking\.com$/
const PAGE_READY = '#hprt-table, #no_availability_msg, [data-testid="searchbox-dates-container"]'
const RESULT_READY = '#hprt-table, #no_availability_msg'
const PAGE_TIMEOUT_MS = 25_000
const RESULT_TIMEOUT_MS = 8_000
const CONTENT_TIMEOUT_MS = 5_000

/** Runs inside the page: a priced row or a filled notice is on the page. */
function hasBookingResult(): boolean {
  if (document.querySelector('#hprt-table .bui-price-display__value') !== null) return true
  return (document.querySelector('#no_availability_msg')?.textContent ?? '').trim().length > 0
}

/** Runs inside the page: gathers the texts the parser needs. */
function collectBookingPage(): Omit<BookingPageSnapshot, 'finalUrl'> {
  const text = (node: Element | null | undefined): string => node?.textContent ?? ''
  const all = (selector: string): Element[] => Array.from(document.querySelectorAll(selector))
  const rows = all('#hprt-table tbody tr')
    .filter((row) => row.querySelector('.bui-price-display__value') !== null)
    .map((row) => ({
      price: text(row.querySelector('.bui-price-display__value')),
      taxes: text(row.querySelector('.prd-taxes-and-fees-under-price')),
      excludedCharges: row.querySelector('.prd-taxes-and-fees-under-price')?.getAttribute('data-excl-charges-raw') || null,
      roomName: text(row.querySelector('.hprt-roomtype-icon-link')),
      occupancy:
        text(row.querySelector('.hprt-table-cell-occupancy .bui-u-sr-only')) || text(row.querySelector('.hprt-table-cell-occupancy')),
      blockId: row.getAttribute('data-block-id'),
      markedForFewerGuests: row.classList.contains('js-hprt-nofit-block-row') || row.hasAttribute('data-nofit-room-id'),
    }))
  // The box holds the reason (no availability, minimum stay) and then a long list of other dates.
  const box = document.querySelector('#no_availability_msg')
  const boxNotice = text(box?.querySelector('.bui-alert')).trim() || text(box).trim()
  const otherNotice = all('[data-testid="no-availability-message"], .bui-alert')
    .map((node) => text(node))
    .find((value) => /זמינות|availability/i.test(value))
  return {
    rows,
    guestCountry: /b_guest_country["']?\s*[:=]\s*["']([a-z]{2})["']/.exec(document.documentElement.innerHTML)?.[1] ?? null,
    noAvailabilityText: boxNotice || otherNotice || null,
    challenged: document.querySelector('[data-testid="searchbox-dates-container"], #hprt-table') === null,
  }
}

async function snapshotBookingPage(page: Page): Promise<BookingPageSnapshot> {
  // The first answer can be a short visitor check that reloads into the real page.
  await page.waitForSelector(PAGE_READY, { state: 'attached', timeout: PAGE_TIMEOUT_MS }).catch(() => undefined)
  await page.waitForSelector(RESULT_READY, { state: 'attached', timeout: RESULT_TIMEOUT_MS }).catch(() => undefined)
  // The notice box can be attached before its text is filled in.
  await page.waitForFunction(hasBookingResult, undefined, { timeout: CONTENT_TIMEOUT_MS }).catch(() => undefined)
  const collected = await page.evaluate(collectBookingPage)
  return { ...collected, finalUrl: page.url() }
}

export async function readBooking(url: string, stay: StayQuery): Promise<SiteParse> {
  return withBrowserPage({ allowedHosts: BOOKING_HOSTS }, async (page) => {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded' })
    if (response?.status() === 403) {
      return { status: 'blocked', total: null, priceText: null, message: 'Booking לא הציג את העמוד לקורא האוטומטי (קוד 403).' }
    }
    return parseBookingPage(await snapshotBookingPage(page), stay)
  })
}
