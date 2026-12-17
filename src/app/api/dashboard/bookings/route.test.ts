import { vi, describe, it, expect, beforeEach } from 'vitest'
import { getServerSession } from 'next-auth'
import { fetchWithTokenRefresh } from '@/lib/beds24/tokenManager'
import { GET, POST, PATCH, DELETE } from './route'

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('@/lib/auth/authOptions', () => ({ authOptions: {} }))
vi.mock('@/lib/beds24/tokenManager', () => ({ fetchWithTokenRefresh: vi.fn() }))
vi.mock('@/lib/beds24/creditGuard', () => ({ detectAndMarkCreditError: vi.fn() }))
vi.mock('@/lib/notifications/bookingAlerts', () => ({ notifyOwnersOfBookingCancellation: vi.fn().mockResolvedValue({}) }))
vi.mock('@/lib/availability/cache', () => ({ refreshRoomCache: vi.fn().mockResolvedValue({ upserted: 10 }) }))
vi.mock('@/lib/supabase/server', () => ({
  createServerClient: () => ({
    from: () => ({ select: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }),
  }),
}))

function bookingsRequest(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', body?: unknown, query = '') {
  return new Request(`http://localhost/api/dashboard/bookings${query}`, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
}

describe('/api/dashboard/bookings — access control', () => {
  const OWNER = { id: 'user-1', propertyId: '306559', roomId: '638851:נוף הרים,672381:גן' }
  const FOREIGN_ROOM_ID = '999999'

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each([
    ['GET', () => GET(bookingsRequest('GET'))],
    ['POST', () => POST(bookingsRequest('POST', { bookings: [{ arrival: '2026-11-18', departure: '2026-11-20' }] }))],
    ['PATCH', () => PATCH(bookingsRequest('PATCH', { bookingId: '98765', notes: 'x' }))],
    ['DELETE', () => DELETE(bookingsRequest('DELETE', { bookingId: '98765', propertyId: '306559', roomId: '638851' }))],
  ])('%s answers 401 without a session and never reaches Beds24, even when the env names a property', async (_method, call) => {
    vi.stubEnv('BEDS24_PROPERTY_ID', '306559')
    vi.stubEnv('BEDS24_ROOM_ID', '638851')
    vi.mocked(getServerSession).mockResolvedValueOnce(null)

    const res = await call()

    expect(res.status).toBe(401)
    expect(fetchWithTokenRefresh).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })

  it.each([
    ['GET', () => GET(bookingsRequest('GET', undefined, `?roomId=${FOREIGN_ROOM_ID}`))],
    ['POST', () => POST(bookingsRequest('POST', { bookings: [{ arrival: '2026-11-18', departure: '2026-11-20' }], roomId: FOREIGN_ROOM_ID }))],
    ['PATCH', () => PATCH(bookingsRequest('PATCH', { bookingId: '98765', roomId: FOREIGN_ROOM_ID, notes: 'x' }))],
    ['DELETE', () => DELETE(bookingsRequest('DELETE', { bookingId: '98765', propertyId: '306559', roomId: FOREIGN_ROOM_ID }))],
  ])('%s answers 403 for a room that does not belong to the user', async (_method, call) => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: OWNER } as any)

    const res = await call()

    expect(res.status).toBe(403)
    expect(fetchWithTokenRefresh).not.toHaveBeenCalled()
  })

  it('GET fetches the requested room when it is one of the user rooms', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: OWNER } as any)
    vi.mocked(fetchWithTokenRefresh).mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    )

    const res = await GET(bookingsRequest('GET', undefined, '?roomId=672381'))

    expect(res.status).toBe(200)
    const calledUrl = new URL(vi.mocked(fetchWithTokenRefresh).mock.calls[0][0] as string)
    expect(calledUrl.searchParams.get('roomId')).toBe('672381')
    expect(calledUrl.searchParams.get('propertyId')).toBe('306559')
  })

  it('DELETE accepts the raw room field of the account, as the dashboard sends it', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: OWNER } as any)
    vi.mocked(fetchWithTokenRefresh).mockResolvedValueOnce(
      new Response(JSON.stringify([{ success: true, modified: { status: 'cancelled' } }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    const res = await DELETE(bookingsRequest('DELETE', { bookingId: '94497983', propertyId: '306559', roomId: OWNER.roomId }))

    expect(res.status).toBe(200)
    const payload = JSON.parse(vi.mocked(fetchWithTokenRefresh).mock.calls[0][1]?.body as string)
    expect(payload[0]).toMatchObject({ id: 94497983, roomId: 638851, status: 'cancelled' })
  })
})

describe('PATCH /api/dashboard/bookings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('handles demo session by returning fake success without calling Beds24', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: {
        id: 'user-demo',
        isDemo: true,
      },
    } as any)

    const request = new Request('http://localhost/api/dashboard/bookings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId: 'res_1002',
        cleaningCost: 300,
        hasCleaning: true,
        cleanerName: 'מרים',
      }),
    })

    const res = await PATCH(request)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.demo).toBe(true)
    expect(fetchWithTokenRefresh).not.toHaveBeenCalled()
  })

  it('updates cleaning cost on an Airbnb channel booking without sending dates or price', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: {
        id: 'user-1',
        propertyId: '12345',
        roomId: '67890',
      },
    } as any)

    vi.mocked(fetchWithTokenRefresh).mockResolvedValueOnce(
      new Response(JSON.stringify([{ success: true, id: 98765 }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    const request = new Request('http://localhost/api/dashboard/bookings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId: '98765',
        propertyId: '12345',
        roomId: '67890',
        cleaningCost: 280,
        hasCleaning: true,
        cleanerName: 'אולגה',
        notes: 'Guest arrived early',
        isChannelBooking: true,
      }),
    })

    const res = await PATCH(request)
    expect(res.status).toBe(200)

    expect(fetchWithTokenRefresh).toHaveBeenCalledTimes(1)
    const callArgs = vi.mocked(fetchWithTokenRefresh).mock.calls[0]
    const payload = JSON.parse(callArgs[1]?.body as string)

    expect(payload).toEqual([
      {
        id: '98765',
        propertyId: '12345',
        roomId: '67890',
        notes: 'Guest arrived early\n[עלות ניקיון: ₪280, מנקה: אולגה]',
        cleaningCost: 280,
        hasCleaning: true,
        cleanerName: 'אולגה',
      },
    ])
    expect(payload[0].arrival).toBeUndefined()
    expect(payload[0].departure).toBeUndefined()
    expect(payload[0].price).toBeUndefined()
  })

  it('replaces existing cleaning tag in notes when updating cleaner price and name', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: {
        id: 'user-1',
        propertyId: '12345',
        roomId: '67890',
      },
    } as any)

    vi.mocked(fetchWithTokenRefresh).mockResolvedValueOnce(
      new Response(JSON.stringify([{ success: true, id: 98765 }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    const request = new Request('http://localhost/api/dashboard/bookings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId: '98765',
        cleaningCost: 350,
        hasCleaning: true,
        cleanerName: 'דנה',
        notes: 'הערות קיימות\n[עלות ניקיון: ₪200, מנקה: דני]',
      }),
    })

    const res = await PATCH(request)
    expect(res.status).toBe(200)

    const callArgs = vi.mocked(fetchWithTokenRefresh).mock.calls[0]
    const payload = JSON.parse(callArgs[1]?.body as string)
    expect(payload[0].notes).toBe('הערות קיימות\n[עלות ניקיון: ₪350, מנקה: דנה]')
    expect(payload[0].cleaningCost).toBe(350)
    expect(payload[0].cleanerName).toBe('דנה')
  })

  it('removes cleaning tag from notes when cleaning is disabled', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: {
        id: 'user-1',
        propertyId: '12345',
        roomId: '67890',
      },
    } as any)

    vi.mocked(fetchWithTokenRefresh).mockResolvedValueOnce(
      new Response(JSON.stringify([{ success: true, id: 98765 }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    const request = new Request('http://localhost/api/dashboard/bookings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId: '98765',
        cleaningCost: 0,
        hasCleaning: false,
        notes: 'הערות קיימות\n[עלות ניקיון: ₪200, מנקה: דני]',
      }),
    })

    const res = await PATCH(request)
    expect(res.status).toBe(200)

    const callArgs = vi.mocked(fetchWithTokenRefresh).mock.calls[0]
    const payload = JSON.parse(callArgs[1]?.body as string)
    expect(payload[0].notes).toBe('הערות קיימות')
    expect(payload[0].cleaningCost).toBe(0)
    expect(payload[0].hasCleaning).toBe(false)
  })
})

describe('DELETE /api/dashboard/bookings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('handles demo session by returning fake success without calling Beds24', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: {
        id: 'user-demo',
        isDemo: true,
      },
    } as any)

    const request = new Request('http://localhost/api/dashboard/bookings', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId: 'res_1002',
        source: 'Airbnb',
        propertyId: '12345',
        roomId: '67890',
      }),
    })

    const res = await DELETE(request)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.demo).toBe(true)
    expect(fetchWithTokenRefresh).not.toHaveBeenCalled()
  })

  it('cancels a channel booking (Airbnb) sending status cancelled to Beds24', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: {
        id: 'user-1',
        propertyId: '306559',
        roomId: '638851',
      },
    } as any)

    vi.mocked(fetchWithTokenRefresh).mockResolvedValueOnce(
      new Response(JSON.stringify([{ success: true, modified: { status: 'cancelled' } }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    const request = new Request('http://localhost/api/dashboard/bookings', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId: '94497983',
        source: 'Airbnb',
        propertyId: '306559',
        roomId: '638851',
        guestName: 'Hadas Kadosh',
        arrival: '2026-11-18',
        departure: '2026-11-20',
      }),
    })

    const res = await DELETE(request)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)

    expect(fetchWithTokenRefresh).toHaveBeenCalledTimes(1)
    const callArgs = vi.mocked(fetchWithTokenRefresh).mock.calls[0]
    const payload = JSON.parse(callArgs[1]?.body as string)
    expect(payload).toEqual([
      {
        id: 94497983,
        propertyId: 306559,
        roomId: 638851,
        status: 'cancelled',
      },
    ])
  })

  it('cancels a Direct booking sending status cancelled to Beds24', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: {
        id: 'user-1',
        propertyId: '306559',
        roomId: '638851',
      },
    } as any)

    vi.mocked(fetchWithTokenRefresh).mockResolvedValueOnce(
      new Response(JSON.stringify([{ success: true, modified: { status: 'cancelled' } }]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )

    const request = new Request('http://localhost/api/dashboard/bookings', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId: '81962508',
        source: 'Direct',
        propertyId: '306559',
        roomId: '638851',
      }),
    })

    const res = await DELETE(request)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
  })

  it('returns 400 when propertyId or roomId is missing', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: { id: 'user-1' },
    } as any)

    const request = new Request('http://localhost/api/dashboard/bookings', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId: '94497983',
        source: 'Airbnb',
      }),
    })

    const res = await DELETE(request)
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.error).toContain('Missing required fields')
  })
})
