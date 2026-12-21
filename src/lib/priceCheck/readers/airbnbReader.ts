/**
 * Opens the Airbnb listing for the stay and reads the booking box, the way a
 * guest who is not logged in sees it. Read-only: nothing is clicked or typed.
 */
import type { Page } from 'playwright-core'
import type { StayQuery } from '../stay'
import { parseAirbnbBookingBox } from './airbnbParse'
import { withBrowserPage } from './browser'
import type { SiteParse } from './siteParse'

export const AIRBNB_HOSTS = /(^|\.)airbnb\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/
const BOOKING_BOX = '[data-section-id="BOOK_IT_SIDEBAR"]'
const BOX_TIMEOUT_MS = 20_000
const PRICE_TIMEOUT_MS = 12_000

const blocked = (status: number): SiteParse => ({
  status: 'blocked',
  total: null,
  priceText: null,
  message: `Airbnb לא הציג את העמוד לקורא האוטומטי (קוד ${status}).`,
})

/** The text of the booking box once it shows a price or a reason for not showing one. */
async function readBookingBoxText(page: Page): Promise<string | null> {
  const box = page.locator(BOOKING_BOX).first()
  const attached = await box.waitFor({ state: 'attached', timeout: BOX_TIMEOUT_MS }).then(() => true, () => false)
  if (!attached) return null
  await page
    .waitForFunction(
      (selector) => /₪|[$€£]|לא זמינ|המינימלי|total/i.test(document.querySelector<HTMLElement>(selector)?.innerText ?? ''),
      BOOKING_BOX,
      { timeout: PRICE_TIMEOUT_MS },
    )
    .catch(() => undefined)
  return box.innerText()
}

export async function readAirbnb(url: string, stay: StayQuery): Promise<SiteParse> {
  return withBrowserPage({ allowedHosts: AIRBNB_HOSTS }, async (page) => {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded' })
    const status = response?.status() ?? 0
    if (status === 403 || status === 429) return blocked(status)
    return parseAirbnbBookingBox(await readBookingBoxText(page), stay)
  })
}
