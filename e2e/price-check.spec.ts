import { test, expect, type Page } from '@playwright/test'
import { E2E_DEMO_USER } from './constants'
import { signInAsUser } from './helpers/session'

/**
 * The price-check page, with every API mocked: no site and no Beds24 account is
 * touched. Dates are taken from next month so they are never in the past.
 */
const OWNER = { ...E2E_DEMO_USER, isDemo: false }
const SCREENSHOTS = 'test-results/price-check'

const pad = (value: number) => String(value).padStart(2, '0')
const iso = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const today = new Date()
const nextMonthDay = (day: number) => iso(new Date(today.getFullYear(), today.getMonth() + 1, day))

const CHECK_IN = nextMonthDay(10)
const MIDDLE = nextMonthDay(11)
const CHECK_OUT = nextMonthDay(12)
const CLOSED_NIGHT = nextMonthDay(20)
const AFTER_CLOSED = nextMonthDay(21)
const NIGHT_PRICE = 700

type Json = Record<string, unknown>

function calendarNights() {
  return Array.from({ length: 120 }, (_, offset) => {
    const date = iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset))
    return { date, price: NIGHT_PRICE, available: date !== CLOSED_NIGHT, minStay: 1 }
  })
}

function quote(overrides: Json = {}) {
  return {
    status: 'bookable',
    total: 1400,
    nightlyTotal: 1400,
    guestSupplement: 0,
    nights: [
      { date: CHECK_IN, price: NIGHT_PRICE, available: true, minStay: 1 },
      { date: MIDDLE, price: NIGHT_PRICE, available: true, minStay: 1 },
    ],
    minStay: 1,
    message: null,
    checkedAt: new Date().toISOString(),
    ...overrides,
  }
}

function reading(channel: string, overrides: Json = {}) {
  return {
    channel,
    status: 'read',
    source: channel === 'direct' ? 'site_data' : 'browser',
    total: 1400,
    totalWithVat: null,
    extraCharges: null,
    priceText: '1,400 ₪',
    extraText: null,
    offers: [],
    message: null,
    url: `https://example.com/${channel}`,
    readAt: new Date().toISOString(),
    durationMs: 4200,
    ...overrides,
  }
}

const NOT_CONFIGURED = {
  status: 'not_configured',
  total: null,
  priceText: null,
  url: null,
  durationMs: 0,
  message: 'לא הוגדר קישור מלא לעמוד הנכס ב-Booking.',
}

interface Mocks {
  quote?: Json
  readings?: Record<string, Json>
  saveStatus?: number
}

interface Recorded {
  reads: Json[]
  quotes: string[]
  saves: Json[]
}

async function setupMocks(page: Page, mocks: Mocks = {}): Promise<Recorded> {
  const recorded: Recorded = { reads: [], quotes: [], saves: [] }
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) })

  // Registered first, so it only catches what no mock below answers: nothing reaches the real server.
  await page.route('**/api/dashboard/**', (route) => route.fulfill(json({ error: 'not mocked' }, 404)))
  await page.route('**/api/dashboard/subscription', (route) =>
    route.fulfill(json({ status: 'active', planId: 'pro', billingCycle: 'monthly', daysRemaining: 30, expiresAt: null })),
  )
  await page.route('**/api/dashboard/room-list', (route) => route.fulfill(json([{ id: OWNER.roomId, name: 'היחידה' }])))
  await page.route('**/api/dashboard/price-check/calendar**', (route) => route.fulfill(json({ nights: calendarNights() })))
  await page.route('**/api/dashboard/price-check/quote**', (route) => {
    recorded.quotes.push(new URL(route.request().url()).search)
    return route.fulfill(json(mocks.quote ?? quote()))
  })
  await page.route('**/api/dashboard/price-check/read', (route) => {
    const body = route.request().postDataJSON() as Json
    recorded.reads.push(body)
    const channel = String(body.channel)
    return route.fulfill(json(reading(channel, mocks.readings?.[channel])))
  })
  await page.route('**/api/dashboard/price-check/channel-urls**', (route) => {
    const settings = {
      urls: { airbnb: '1234567890', booking: '', direct: 'my-place' },
      isAutoDetected: { airbnb: true, booking: false, direct: true },
      configured: { airbnb: true, booking: false, direct: true },
    }
    if (route.request().method() !== 'POST') return route.fulfill(json(settings))

    const body = route.request().postDataJSON() as Json
    recorded.saves.push(body)
    if (mocks.saveStatus && mocks.saveStatus !== 200) {
      return route.fulfill(json({ error: 'הקישור ל-Booking אינו כתובת של עמוד נכס.' }, mocks.saveStatus))
    }
    return route.fulfill(
      json({
        urls: { airbnb: body.airbnb, booking: body.booking, direct: body.direct },
        isAutoDetected: { airbnb: false, booking: false, direct: false },
        configured: { airbnb: true, booking: true, direct: true },
      }),
    )
  })
  return recorded
}

/** Waits until the calendar shows prices; `pricedDay` is a day of the month the calendar opens on. */
async function openPage(page: Page, query = '', pricedDay = iso(today)) {
  await page.goto(`/dashboard/price-check${query}`)
  // The first request to a freshly started server can take a while.
  await expect(page.getByRole('heading', { name: 'בדיקת מחירים ברשת' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId(`stay-day-${pricedDay}`)).toContainText(String(NIGHT_PRICE))
}

async function pickStay(page: Page, checkIn = CHECK_IN, checkOut = CHECK_OUT) {
  await page.getByTestId(`stay-day-${checkIn}`).click()
  await page.getByTestId(`stay-day-${checkOut}`).click()
}

async function runCheck(page: Page) {
  await pickStay(page)
  await page.getByTestId('price-check-submit-btn').click()
  await expect(page.getByTestId('price-check-results')).toBeVisible()
}

test.describe('Price check page', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signInAsUser(context, baseURL!, OWNER)
  })

  test('shows a two-month calendar with the nightly price under each day', async ({ page }) => {
    await setupMocks(page)
    await openPage(page)

    await expect(page.getByTestId('price-check-page')).toBeVisible()
    await expect(page.getByTestId(`stay-month-${iso(today).slice(0, 7)}`)).toBeVisible()
    await expect(page.getByTestId(`stay-month-${CHECK_IN.slice(0, 7)}`)).toBeVisible()
    await expect(page.getByTestId(`stay-day-${CHECK_IN}`)).toContainText(String(NIGHT_PRICE))
    await expect(page.getByTestId(`stay-day-${CLOSED_NIGHT}`)).toContainText('סגור')
    await expect(page.getByTestId('stay-calendar-prev')).toBeDisabled()

    // Nothing is checked before dates are chosen.
    await expect(page.getByTestId('price-check-submit-btn')).toBeDisabled()
    await expect(page.getByTestId('price-check-results')).toHaveCount(0)

    await page.screenshot({ path: `${SCREENSHOTS}/calendar.png`, fullPage: true })
  })

  test('chooses a stay by clicking the check-in and the check-out day', async ({ page }) => {
    await setupMocks(page)
    await openPage(page)

    await page.getByTestId(`stay-day-${CHECK_IN}`).click()
    await expect(page.getByTestId(`stay-day-${CHECK_IN}`)).toHaveAttribute('data-role', 'check_in')
    await expect(page.getByTestId('price-check-submit-btn')).toBeDisabled()

    // The stay is previewed under the pointer before the second click.
    await page.getByTestId(`stay-day-${CHECK_OUT}`).hover()
    await expect(page.getByTestId(`stay-day-${MIDDLE}`)).toHaveAttribute('data-role', 'preview')

    await page.getByTestId(`stay-day-${CHECK_OUT}`).click()
    await expect(page.getByTestId(`stay-day-${MIDDLE}`)).toHaveAttribute('data-role', 'in_stay')
    await expect(page.getByTestId(`stay-day-${CHECK_OUT}`)).toHaveAttribute('data-role', 'check_out')
    await expect(page.getByTestId('stay-outline')).toContainText('2 לילות')
    await expect(page.getByTestId('stay-outline')).toContainText('1,400')
    await expect(page.getByTestId('price-check-submit-btn')).toBeEnabled()

    await page.getByTestId('stay-clear').click()
    await expect(page.getByTestId(`stay-day-${CHECK_IN}`)).toHaveAttribute('data-role', 'idle')
    await expect(page.getByTestId('price-check-submit-btn')).toBeDisabled()
  })

  test('warns about a closed night in the stay, and still lets it be checked', async ({ page }) => {
    await setupMocks(page)
    await openPage(page)

    await pickStay(page, CLOSED_NIGHT, AFTER_CLOSED)

    await expect(page.getByTestId('stay-notes')).toContainText('לילה סגור או תפוס')
    await expect(page.getByTestId('price-check-submit-btn')).toBeEnabled()
  })

  test('changes the number of guests with the steppers', async ({ page }) => {
    const recorded = await setupMocks(page)
    await openPage(page)

    await expect(page.getByTestId('adults-input')).toHaveValue('2')
    await page.getByTestId('adults-increment').click()
    await expect(page.getByTestId('adults-input')).toHaveValue('3')
    await expect(page.getByTestId('children-decrement')).toBeDisabled()
    await page.getByTestId('children-increment').click()

    await runCheck(page)

    await expect(page.getByTestId('beds24-total')).toBeVisible()
    expect(recorded.quotes[0]).toContain('adults=3')
    expect(recorded.quotes[0]).toContain('children=1')
    expect(recorded.reads.every((body) => body.adults === 3 && body.children === 1)).toBe(true)
  })

  test('reads every channel and reports a full match', async ({ page }) => {
    const recorded = await setupMocks(page)
    await openPage(page)
    await runCheck(page)

    await expect(page.getByTestId('beds24-total')).toContainText('1,400')
    for (const channel of ['airbnb', 'booking', 'direct']) {
      await expect(page.getByTestId(`channel-card-${channel}`)).toHaveAttribute('data-status', 'read')
      await expect(page.getByTestId(`channel-total-${channel}`)).toContainText('1,400')
      await expect(page.getByTestId(`channel-verdict-${channel}`)).toHaveAttribute('data-verdict', 'match')
    }
    await expect(page.getByTestId('price-check-summary')).toHaveAttribute('data-tone', 'good')
    await expect(page.getByTestId('channel-link-airbnb')).toHaveAttribute('href', 'https://example.com/airbnb')

    // The page asks for a channel and a stay only; it never sends an address to open.
    expect(recorded.reads.map((body) => body.channel).sort()).toEqual(['airbnb', 'booking', 'direct'])
    const allowedKeys = ['adults', 'channel', 'checkIn', 'checkOut', 'children', 'roomId']
    for (const body of recorded.reads) {
      expect(Object.keys(body).filter((key) => !allowedKeys.includes(key))).toEqual([])
      expect(body).toMatchObject({ checkIn: CHECK_IN, checkOut: CHECK_OUT, adults: 2, children: 0, roomId: OWNER.roomId })
    }

    await page.screenshot({ path: `${SCREENSHOTS}/results-match.png`, fullPage: true })
  })

  test('flags a site whose price differs from Beds24', async ({ page }) => {
    await setupMocks(page, {
      readings: {
        airbnb: { total: 1694, priceText: '1,694 ₪' },
        booking: { total: 1400, extraCharges: 252, extraText: '+252 ₪ מסים וחיובים' },
      },
    })
    await openPage(page)
    await runCheck(page)

    const airbnbVerdict = page.getByTestId('channel-verdict-airbnb')
    await expect(airbnbVerdict).toHaveAttribute('data-verdict', 'site_higher')
    await expect(airbnbVerdict).toContainText('294')
    await expect(airbnbVerdict).toContainText('21%')
    await expect(page.getByTestId('channel-verdict-booking')).toHaveAttribute('data-verdict', 'match')
    await expect(page.getByTestId('channel-extra-booking')).toContainText('252')
    await expect(page.getByTestId('channel-extra-booking')).toContainText('1,652')
    await expect(page.getByTestId('price-check-summary')).toHaveAttribute('data-tone', 'bad')

    await page.screenshot({ path: `${SCREENSHOTS}/results-mismatch.png`, fullPage: true })
  })

  test('compares with VAT when the site showed the price without it', async ({ page }) => {
    await setupMocks(page, { readings: { booking: { total: 1187, totalWithVat: 1401, priceText: '1,187 ₪' } } })
    await openPage(page)
    await runCheck(page)

    await expect(page.getByTestId('channel-total-booking')).toContainText('1,187')
    await expect(page.getByTestId('channel-vat-booking')).toContainText('1,401')
    await expect(page.getByTestId('channel-verdict-booking')).toHaveAttribute('data-verdict', 'match')
    await expect(page.getByTestId('channel-vat-airbnb')).toHaveCount(0)
    await expect(page.getByTestId('price-check-summary')).toHaveAttribute('data-tone', 'good')
    await page.screenshot({ path: `${SCREENSHOTS}/without-vat.png`, fullPage: true })
  })

  test('flags a site that sells a stay Beds24 has closed', async ({ page }) => {
    await setupMocks(page, {
      quote: quote({ status: 'closed', total: null, message: 'יש לילה סגור או תפוס בשהייה.' }),
      readings: {
        airbnb: { total: 1400 },
        booking: { status: 'unavailable', total: null, priceText: null, message: 'האתר אינו מציע את התאריכים האלה.' },
        direct: { status: 'unavailable', total: null, priceText: null },
      },
    })
    await openPage(page)
    await runCheck(page)

    await expect(page.getByTestId('beds24-status')).toBeVisible()
    await expect(page.getByTestId('channel-verdict-airbnb')).toHaveAttribute('data-verdict', 'site_open')
    await expect(page.getByTestId('channel-verdict-booking')).toHaveAttribute('data-verdict', 'both_closed')
    await expect(page.getByTestId('price-check-summary')).toHaveAttribute('data-tone', 'bad')
  })

  test('shows no price for a site that was not read, and does not call the run a match', async ({ page }) => {
    await setupMocks(page, {
      readings: {
        airbnb: { status: 'blocked', total: null, priceText: null, message: 'האתר חסם את הקריאה.' },
        booking: NOT_CONFIGURED,
      },
    })
    await openPage(page)
    await runCheck(page)

    await expect(page.getByTestId('channel-card-airbnb')).toHaveAttribute('data-status', 'blocked')
    await expect(page.getByTestId('channel-total-airbnb')).toHaveText('—')
    await expect(page.getByTestId('channel-verdict-airbnb')).toHaveCount(0)
    await expect(page.getByTestId('channel-card-booking')).toHaveAttribute('data-status', 'not_configured')
    await expect(page.getByTestId('channel-verdict-direct')).toHaveAttribute('data-verdict', 'match')
    await expect(page.getByTestId('price-check-summary')).toHaveAttribute('data-tone', 'warn')

    // A channel without a link leads to the settings panel.
    await page.getByTestId('channel-configure-booking').click()
    await expect(page.getByTestId('channel-url-settings-card')).toBeVisible()
  })

  test('re-reads a single channel on request', async ({ page }) => {
    const recorded = await setupMocks(page)
    await openPage(page)
    await runCheck(page)
    await expect(page.getByTestId('channel-card-airbnb')).toHaveAttribute('data-status', 'read')
    const readsBefore = recorded.reads.length

    await page.getByTestId('channel-reread-airbnb').click()

    await expect.poll(() => recorded.reads.length).toBe(readsBefore + 1)
    expect(recorded.reads.at(-1)?.channel).toBe('airbnb')
  })

  test('runs at once when opened from the price calendar link', async ({ page }) => {
    const recorded = await setupMocks(page)
    // The calendar opens on the month of the stay, not on the current month.
    await openPage(page, `?checkIn=${CHECK_IN}&checkOut=${CHECK_OUT}&auto=true`, MIDDLE)

    await expect(page.getByTestId('price-check-results')).toBeVisible()
    await expect(page.getByTestId(`stay-day-${CHECK_IN}`)).toHaveAttribute('data-role', 'check_in')
    await expect(page.getByTestId('beds24-total')).toContainText('1,400')
    expect(recorded.quotes[0]).toContain(`checkIn=${CHECK_IN}`)
  })

  test('saves the channel links from the settings panel', async ({ page }) => {
    const recorded = await setupMocks(page)
    await openPage(page)

    await page.getByTestId('channel-settings-toggle').click()
    await expect(page.getByTestId('airbnb-url-input')).toHaveValue('1234567890')
    await page.getByTestId('booking-url-input').fill('https://www.booking.com/hotel/il/some-place.he.html')
    await page.getByTestId('save-urls-btn').click()

    await expect(page.getByTestId('channel-url-settings-card')).toHaveCount(0)
    expect(recorded.saves).toHaveLength(1)
    expect(recorded.saves[0]).toMatchObject({
      airbnb: '1234567890',
      booking: 'https://www.booking.com/hotel/il/some-place.he.html',
      direct: 'my-place',
    })
  })

  test('keeps the settings panel open and shows the reason when a link is refused', async ({ page }) => {
    await setupMocks(page, { saveStatus: 400 })
    await openPage(page)

    await page.getByTestId('channel-settings-toggle').click()
    await page.getByTestId('booking-url-input').fill('some-place')
    await page.getByTestId('save-urls-btn').click()

    await expect(page.getByTestId('channel-url-error')).toContainText('Booking')
    await expect(page.getByTestId('channel-url-settings-card')).toBeVisible()
  })

  test('works on a phone: one month at a time, results stacked', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 })
    await setupMocks(page)
    await openPage(page)

    await expect(page.getByTestId(`stay-month-${CHECK_IN.slice(0, 7)}`)).toBeHidden()
    await page.getByTestId('stay-calendar-next').click()
    await expect(page.getByTestId(`stay-month-${CHECK_IN.slice(0, 7)}`).first()).toBeVisible()

    await pickStay(page)
    await page.getByTestId('price-check-submit-btn').click()

    await expect(page.getByTestId('channel-verdict-airbnb')).toHaveAttribute('data-verdict', 'match')
    await expect(page.getByTestId('channel-card-direct')).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)

    await page.screenshot({ path: `${SCREENSHOTS}/mobile.png`, fullPage: true })
  })
})
