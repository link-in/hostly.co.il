import { describe, expect, it, vi } from 'vitest'
import { describeChannelSettings } from './channelSettings'
import { readChannel, type ReadChannelDeps, type ReadChannelRequest } from './readChannel'
import { BrowserUnavailableError } from './readers/browser'
import type { SiteParse } from './readers/siteParse'
import type { StayQuery } from './stay'
import type { ChannelId } from './types'

vi.mock('@/lib/landingBuilder/availability/serverAvailability', () => ({ getRoomAvailability: vi.fn() }))
vi.mock('@/lib/onboarding/tokens', () => ({ resolveBeds24Tokens: vi.fn() }))
vi.mock('@/lib/pricing/resolvePropertyChannels', () => ({ resolvePropertyChannels: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: vi.fn() }))

const stay: StayQuery = { checkIn: '2027-01-10', checkOut: '2027-01-12', adults: 2, children: 0 }
const request = (channel: ChannelId): ReadChannelRequest => ({ channel, stay, userId: 'user-1', propertyId: 'prop-1', roomId: '100' })
const read = (total: number): SiteParse => ({ status: 'read', total, priceText: `${total} ₪`, message: null })
const NOT_AUTO = { airbnb: false, booking: false, direct: false }

const LINKS = {
  airbnb: 'https://www.airbnb.com/rooms/1234567890',
  booking: 'https://www.booking.com/hotel/il/some-place.html',
  direct: 'my-place.co.il',
}

function deps(urls: Partial<typeof LINKS> = LINKS, overrides: Partial<ReadChannelDeps> = {}): ReadChannelDeps {
  const times = [new Date('2026-12-21T10:00:00.000Z'), new Date('2026-12-21T10:00:07.000Z')]
  return {
    loadSettings: vi.fn(async () => describeChannelSettings({ airbnb: '', booking: '', direct: '', ...urls }, NOT_AUTO)),
    readAirbnb: vi.fn(async () => read(1400)),
    readBooking: vi.fn(async () => ({ ...read(1400), extraCharges: 252, extraText: '+252 ₪ מסים וחיובים', offers: [{ label: 'בית', price: 1400 }] })),
    readDirect: vi.fn(async () => ({ ...read(1400), priceText: null })),
    now: vi.fn(() => times.shift() ?? new Date('2026-12-21T10:00:07.000Z')),
    ...overrides,
  }
}

describe('readChannel', () => {
  it('reads Airbnb from the listing page built on the server, for the stay', async () => {
    const d = deps()
    const reading = await readChannel(request('airbnb'), d)

    expect(d.readAirbnb).toHaveBeenCalledWith(
      'https://www.airbnb.com/rooms/1234567890?check_in=2027-01-10&check_out=2027-01-12&adults=2&currency=ILS',
      stay,
    )
    expect(reading).toMatchObject({
      channel: 'airbnb',
      status: 'read',
      source: 'browser',
      total: 1400,
      extraCharges: null,
      offers: [],
      message: null,
      readAt: '2026-12-21T10:00:07.000Z',
      durationMs: 7000,
    })
    expect(reading.url).toContain('https://www.airbnb.com/rooms/1234567890')
  })

  it('reads Booking from the property page and keeps the charges the site adds', async () => {
    const d = deps()
    const reading = await readChannel(request('booking'), d)

    expect(vi.mocked(d.readBooking).mock.calls[0][0]).toMatch(/^https:\/\/www\.booking\.com\/hotel\/il\/some-place\.he\.html\?checkin=2027-01-10&checkout=2027-01-12/)
    expect(reading).toMatchObject({ status: 'read', source: 'browser', total: 1400, extraCharges: 252 })
    expect(reading.offers).toHaveLength(1)
  })

  it('takes the direct-site price from the site data, not from a browser', async () => {
    const d = deps()
    const reading = await readChannel(request('direct'), d)

    expect(d.readDirect).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1', roomId: '100' }), stay)
    expect(d.readAirbnb).not.toHaveBeenCalled()
    expect(d.readBooking).not.toHaveBeenCalled()
    expect(reading).toMatchObject({ status: 'read', source: 'site_data', total: 1400, url: 'https://my-place.co.il' })
  })

  it.each<[ChannelId, Partial<typeof LINKS>]>([
    ['airbnb', { airbnb: '' }],
    ['booking', { booking: '' }],
    ['booking', { booking: 'some-place' }],
    ['booking', { booking: '1234567' }],
    ['direct', { direct: '' }],
  ])('reports %s as not configured when the saved link is %j, and reads nothing', async (channel, urls) => {
    const d = deps({ ...LINKS, ...urls })
    const reading = await readChannel(request(channel), d)

    expect(reading).toMatchObject({ status: 'not_configured', total: null, url: null })
    expect(reading.message).toBeTruthy()
    expect(d.readAirbnb).not.toHaveBeenCalled()
    expect(d.readBooking).not.toHaveBeenCalled()
    expect(d.readDirect).not.toHaveBeenCalled()
  })

  it('never opens a saved address that is not a listing on the channel itself', async () => {
    const d = deps({ ...LINKS, airbnb: 'https://example.com/rooms/1234567890', booking: 'http://169.254.169.254/hotel/il/x.html' })

    expect((await readChannel(request('airbnb'), d)).status).toBe('not_configured')
    expect((await readChannel(request('booking'), d)).status).toBe('not_configured')
    expect(d.readAirbnb).not.toHaveBeenCalled()
    expect(d.readBooking).not.toHaveBeenCalled()
  })

  it('passes on what the site said when the stay is not offered', async () => {
    const unavailable: SiteParse = { status: 'unavailable', total: null, priceText: null, message: 'Airbnb: התאריכים האלה לא זמינים.' }
    const reading = await readChannel(request('airbnb'), deps(LINKS, { readAirbnb: vi.fn(async () => unavailable) }))

    expect(reading).toMatchObject({ status: 'unavailable', total: null, message: unavailable.message })
  })

  it('reports a failed reading without inventing a price', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const reading = await readChannel(request('airbnb'), deps(LINKS, { readAirbnb: vi.fn(async () => Promise.reject(new Error('boom'))) }))

    expect(reading).toMatchObject({ status: 'failed', total: null, priceText: null })
    expect(reading.message).toBeTruthy()
    errorLog.mockRestore()
  })

  it('says so when the server could not start the browser', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const cause = new Error('no chromium: /tmp/chromium: error while loading shared libraries: libnss3.so: cannot open shared object file')
    const failing = vi.fn(async () => Promise.reject(new BrowserUnavailableError(cause)))
    const reading = await readChannel(request('booking'), deps(LINKS, { readBooking: failing }))

    expect(reading.status).toBe('failed')
    expect(reading.message).toContain('הדפדפן')
    expect(reading.message).toContain('missing-library libnss3.so')
    // The full cause goes to the server log; the page gets only the short code.
    expect(String(errorLog.mock.calls[0][1])).toContain('no chromium')
    expect(reading.message).not.toContain('no chromium')
    errorLog.mockRestore()
  })

  it('reports a page that did not load in time', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const timeout = Object.assign(new Error('Timeout 30000ms exceeded'), { name: 'TimeoutError' })
    const reading = await readChannel(request('airbnb'), deps(LINKS, { readAirbnb: vi.fn(async () => Promise.reject(timeout)) }))

    expect(reading.message).toContain('בזמן')
    errorLog.mockRestore()
  })
})
