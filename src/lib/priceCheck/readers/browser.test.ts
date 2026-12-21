import { describe, expect, it } from 'vitest'
import { AIRBNB_HOSTS } from './airbnbReader'
import { BOOKING_HOSTS } from './bookingReader'
import { BrowserUnavailableError, desktopUserAgent } from './browser'

describe('desktopUserAgent', () => {
  it('presents the running Chromium version as a regular desktop browser', () => {
    const userAgent = desktopUserAgent('149.0.7827.55')
    expect(userAgent).toContain('Chrome/149.0.0.0')
    expect(userAgent).not.toContain('Headless')
  })
})

describe('BrowserUnavailableError', () => {
  it('keeps the original failure as its cause', () => {
    const cause = new Error('executable missing')
    expect(new BrowserUnavailableError(cause).cause).toBe(cause)
  })
})

describe('hosts the reader may navigate to', () => {
  it.each(['www.airbnb.com', 'he.airbnb.com', 'airbnb.co.il', 'www.airbnb.com.au'])('allows Airbnb host %s', (host) => {
    expect(AIRBNB_HOSTS.test(host)).toBe(true)
  })

  it.each(['example.com', 'airbnb.com.example.org', 'notairbnb.com', 'localhost', '169.254.169.254'])('blocks %s for Airbnb', (host) => {
    expect(AIRBNB_HOSTS.test(host)).toBe(false)
  })

  it.each(['www.booking.com', 'booking.com', 'm.booking.com'])('allows Booking host %s', (host) => {
    expect(BOOKING_HOSTS.test(host)).toBe(true)
  })

  it.each(['example.com', 'www.booking.com.example.org', 'evilbooking.com', 'secure.booking.com.attacker.io', '127.0.0.1'])(
    'blocks %s for Booking',
    (host) => {
      expect(BOOKING_HOSTS.test(host)).toBe(false)
    },
  )
})
