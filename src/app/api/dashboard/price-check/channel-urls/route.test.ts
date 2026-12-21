import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import { loadChannelSettings, saveChannelLinks } from '@/lib/priceCheck/channelSettings'
import { GET, POST } from './route'

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('@/lib/auth/authOptions', () => ({ authOptions: {} }))
vi.mock('@/lib/priceCheck/channelSettings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/priceCheck/channelSettings')>()),
  loadChannelSettings: vi.fn(),
  saveChannelLinks: vi.fn(),
}))
vi.mock('@/lib/onboarding/tokens', () => ({ resolveBeds24Tokens: vi.fn() }))
vi.mock('@/lib/pricing/resolvePropertyChannels', () => ({ resolvePropertyChannels: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: vi.fn() }))

const OWNER = { user: { id: 'user-1', propertyId: 'prop-1', roomId: '100,200' } }
const URL = 'http://localhost/api/dashboard/price-check/channel-urls'
const LINKS = { airbnb: '1234567890', booking: 'https://www.booking.com/hotel/il/some-place.html', direct: 'my-place.co.il' }

const get = (query = '') => GET(new NextRequest(`${URL}${query}`))
const post = (body: unknown) => POST(new NextRequest(URL, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }))

describe('/api/dashboard/price-check/channel-urls', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue(OWNER as never)
    vi.mocked(saveChannelLinks).mockImplementation(async (_room, links) => ({ ok: true, links }))
  })

  describe('GET', () => {
    it('answers 401 without a session', async () => {
      vi.mocked(getServerSession).mockResolvedValue(null)

      expect((await get()).status).toBe(401)
      expect(loadChannelSettings).not.toHaveBeenCalled()
    })

    it('returns the links of the chosen room', async () => {
      const settings = { urls: LINKS, isAutoDetected: { airbnb: true, booking: false, direct: false }, configured: { airbnb: true, booking: true, direct: true } }
      vi.mocked(loadChannelSettings).mockResolvedValue(settings)

      const res = await get('?roomId=200')

      expect(await res.json()).toEqual(settings)
      expect(loadChannelSettings).toHaveBeenCalledWith({ userId: 'user-1', propertyId: 'prop-1', roomId: '200' })
    })

    it('refuses a room that belongs to someone else', async () => {
      expect((await get('?roomId=999')).status).toBe(403)
      expect(loadChannelSettings).not.toHaveBeenCalled()
    })
  })

  describe('POST', () => {
    it('answers 401 without a session and saves nothing', async () => {
      vi.mocked(getServerSession).mockResolvedValue(null)

      expect((await post(LINKS)).status).toBe(401)
      expect(saveChannelLinks).not.toHaveBeenCalled()
    })

    it('saves valid links for the room and reports which are usable', async () => {
      const res = await post({ ...LINKS, roomId: '200' })

      expect(res.status).toBe(200)
      expect(saveChannelLinks).toHaveBeenCalledWith({ userId: 'user-1', propertyId: 'prop-1', roomId: '200' }, LINKS)
      expect(await res.json()).toMatchObject({ urls: LINKS, configured: { airbnb: true, booking: true, direct: true } })
    })

    it('refuses to save under a room that belongs to someone else', async () => {
      const res = await post({ ...LINKS, roomId: '999' })

      expect(res.status).toBe(403)
      expect(saveChannelLinks).not.toHaveBeenCalled()
    })

    it.each([
      ['an Airbnb link on another host', { ...LINKS, airbnb: 'https://example.com/rooms/1234567890' }],
      ['a Booking property name instead of a link', { ...LINKS, booking: 'some-place' }],
      ['a Booking link to an internal address', { ...LINKS, booking: 'http://169.254.169.254/hotel/il/x.html' }],
      ['a direct-site address that is not a site', { ...LINKS, direct: 'javascript:alert(1)' }],
      ['a link that is not text', { ...LINKS, airbnb: { href: 'x' } }],
    ])('answers 400 for %s and saves nothing', async (_label, body) => {
      const res = await post(body)

      expect(res.status).toBe(400)
      expect((await res.json()).error).toBeTruthy()
      expect(saveChannelLinks).not.toHaveBeenCalled()
    })

    it('answers 400 for a body that is not JSON', async () => {
      expect((await post('not json')).status).toBe(400)
    })

    it('clears links that are sent empty', async () => {
      await post({ airbnb: '', booking: '', direct: '' })

      expect(saveChannelLinks).toHaveBeenCalledWith(expect.anything(), { airbnb: '', booking: '', direct: '' })
    })

    it('answers 500 when the save fails', async () => {
      vi.mocked(saveChannelLinks).mockResolvedValue({ ok: false })

      expect((await post(LINKS)).status).toBe(500)
    })

    it('does not let the demo account save links', async () => {
      vi.mocked(getServerSession).mockResolvedValue({ user: { id: 'demo', isDemo: true } } as never)

      expect((await post(LINKS)).status).toBe(403)
      expect(saveChannelLinks).not.toHaveBeenCalled()
    })
  })
})
