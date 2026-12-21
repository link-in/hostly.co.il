/**
 * The browser the price reader uses. One short-lived browser per reading:
 * no cookies, no login, nothing kept between readings.
 *
 * On the hosting platform the browser comes from `@sparticuz/chromium`; on a
 * developer machine, from the Chromium that Playwright installs.
 */
import type { Browser, Page } from 'playwright-core'

const VIEWPORT = { width: 1280, height: 900 }
const SKIPPED_RESOURCES = new Set(['image', 'media', 'font'])
export const NAVIGATION_TIMEOUT_MS = 30_000

export class BrowserUnavailableError extends Error {
  constructor(cause: unknown) {
    super('The price reader could not start a browser', { cause })
    this.name = 'BrowserUnavailableError'
  }
}

const isServerless = (): boolean => Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME)

async function launchBrowser(): Promise<Browser> {
  try {
    const { chromium } = await import('playwright-core')
    if (isServerless()) {
      const { default: serverlessChromium } = await import('@sparticuz/chromium')
      return await chromium.launch({
        args: serverlessChromium.args,
        executablePath: await serverlessChromium.executablePath(),
        headless: true,
      })
    }
    return await chromium.launch({ headless: true, executablePath: process.env.PRICE_CHECK_BROWSER_PATH || undefined })
  } catch (error) {
    throw new BrowserUnavailableError(error)
  }
}

/**
 * The sites answer a browser that announces itself as headless with a page
 * that drops the dates, so the reader presents the same Chromium as a regular
 * desktop browser.
 */
export function desktopUserAgent(browserVersion: string): string {
  const major = browserVersion.split('.')[0] || '149'
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
}

export interface BrowserPageOptions {
  /** The only hosts the page itself may navigate to. */
  allowedHosts: RegExp
}

/** Runs `task` with a fresh page and always closes the browser afterwards. */
export async function withBrowserPage<T>(options: BrowserPageOptions, task: (page: Page) => Promise<T>): Promise<T> {
  const browser = await launchBrowser()
  try {
    const context = await browser.newContext({
      userAgent: desktopUserAgent(browser.version()),
      locale: 'he-IL',
      timezoneId: 'Asia/Jerusalem',
      viewport: VIEWPORT,
    })
    const page = await context.newPage()
    await context.route('**/*', (route) => {
      const request = route.request()
      const isPageNavigation = request.isNavigationRequest() && request.frame() === page.mainFrame()
      if (isPageNavigation && !options.allowedHosts.test(new URL(request.url()).hostname)) return route.abort()
      return SKIPPED_RESOURCES.has(request.resourceType()) ? route.abort() : route.continue()
    })
    page.setDefaultNavigationTimeout(NAVIGATION_TIMEOUT_MS)
    return await task(page)
  } finally {
    await browser.close().catch(() => undefined)
  }
}
