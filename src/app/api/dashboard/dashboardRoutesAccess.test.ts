/**
 * Access control for the read-only dashboard routes that talk to Beds24:
 * no session means 401 and no call to Beds24, with no fallback to the
 * property and room named in the environment.
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import { getServerSession } from 'next-auth'
import { fetchWithTokenRefresh } from '@/lib/beds24/tokenManager'
import { GET as getPricing } from './pricing/route'
import { GET as getReservations } from './reservations/route'
import { GET as getRoomList } from './room-list/route'
import { GET as getProperties } from './properties/route'

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('@/lib/auth/authOptions', () => ({ authOptions: {} }))
vi.mock('@/lib/beds24/tokenManager', () => ({ fetchWithTokenRefresh: vi.fn() }))
vi.mock('@/lib/beds24/creditGuard', () => ({ detectAndMarkCreditError: vi.fn() }))

const OWNER = { id: 'user-1', propertyId: '306559', roomId: '638851:נוף הרים' }

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('BEDS24_PROPERTY_ID', '306559')
  vi.stubEnv('BEDS24_ROOM_ID', '638851')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('dashboard routes without a session', () => {
  it.each([
    ['pricing', getPricing],
    ['reservations', getReservations],
    ['room-list', getRoomList],
    ['properties', getProperties],
  ])('GET /api/dashboard/%s answers 401 and never reaches Beds24', async (_name, handler) => {
    vi.mocked(getServerSession).mockResolvedValue(null)

    const response = await handler()

    expect(response.status).toBe(401)
    expect(fetchWithTokenRefresh).not.toHaveBeenCalled()
  })
})

describe('dashboard routes with a session', () => {
  it.each([
    ['pricing', getPricing, '/pricing'],
    ['reservations', getReservations, '/reservations'],
  ])('GET /api/dashboard/%s asks Beds24 for the property and first room of the user', async (_name, handler, path) => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { ...OWNER, propertyId: '744000', roomId: '744952:Bay leaves,744953:חדר שני' } } as never)
    vi.mocked(fetchWithTokenRefresh).mockResolvedValue(jsonResponse({ success: true, data: [] }))

    const response = await handler()

    expect(response.status).toBe(200)
    const calledUrl = new URL(vi.mocked(fetchWithTokenRefresh).mock.calls[0][0] as string)
    expect(calledUrl.pathname.endsWith(path)).toBe(true)
    expect(calledUrl.searchParams.get('propertyId')).toBe('744000')
    expect(calledUrl.searchParams.get('roomId')).toBe('744952')
  })

  it('GET /api/dashboard/room-list lists the rooms of the property of the user', async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: OWNER } as never)
    vi.mocked(fetchWithTokenRefresh).mockResolvedValue(
      jsonResponse({ data: [{ id: 638851, name: 'נוף הרים בדפנה' }, { id: 700000, name: 'חדר אחר בנכס' }] }),
    )

    const response = await getRoomList()

    expect(await response.json()).toEqual([{ id: '638851', name: 'נוף הרים בדפנה' }])
    const calledUrl = new URL(vi.mocked(fetchWithTokenRefresh).mock.calls[0][0] as string)
    expect(calledUrl.searchParams.get('propertyId')).toBe('306559')
  })

  it('GET /api/dashboard/properties returns only the property of the user, even on a shared Beds24 account', async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: OWNER } as never)
    vi.mocked(fetchWithTokenRefresh).mockResolvedValue(
      jsonResponse({ success: true, count: 2, data: [{ id: 306559, name: 'mine' }, { id: 111111, name: 'someone else' }] }),
    )

    const response = await getProperties()

    expect(await response.json()).toEqual({ success: true, count: 1, data: [{ id: 306559, name: 'mine' }] })
    const calledUrl = new URL(vi.mocked(fetchWithTokenRefresh).mock.calls[0][0] as string)
    expect(calledUrl.searchParams.get('id')).toBe('306559')
  })

  it('GET /api/dashboard/properties answers 400 for a user without a property', async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: 'user-2', propertyId: '', roomId: '' } } as never)

    const response = await getProperties()

    expect(response.status).toBe(400)
    expect(fetchWithTokenRefresh).not.toHaveBeenCalled()
  })
})
