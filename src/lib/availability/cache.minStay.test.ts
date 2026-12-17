import { vi, describe, it, expect, beforeEach } from 'vitest'
import { createFakeSupabaseClient, type FakeSupabaseClient } from '@/__tests__/helpers/fakeSupabase'

let fakeClient: FakeSupabaseClient
const fetchMock = vi.fn()

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient }))
vi.mock('@/lib/beds24/tokenManager', () => ({ fetchWithTokenRefresh: (...args: unknown[]) => fetchMock(...args) }))

import { refreshRoomCache } from './cache'

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

// דצמבר 2026: ה-16 הוא יום רביעי, ה-17 חמישי וה-18 שישי.
const calendarResponse = {
  data: [{
    roomId: 638851,
    calendar: [
      { from: '2026-12-16', to: '2026-12-16', price1: 500, numAvail: 1, minStay: 1 },
      { from: '2026-12-17', to: '2026-12-18', price1: 700, numAvail: 1, minStay: 2 },
    ],
  }],
}

beforeEach(() => {
  fakeClient = createFakeSupabaseClient({ availability_cache: [] })
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url: string) =>
    url.includes('/inventory/rooms/calendar') ? json(calendarResponse) : json({ data: [] }),
  )
})

describe('refreshRoomCache — minimum stay', () => {
  it('asks Beds24 for the minimum stay', async () => {
    await refreshRoomCache('user-1', '306559', '638851', 'token', 'refresh')

    const calendarCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/inventory/rooms/calendar'))
    expect(new URL(String(calendarCall?.[0])).searchParams.get('includeMinStay')).toBe('1')
  })

  it('stores the minimum stay Beds24 returned, so Thursday and Friday keep 2 nights', async () => {
    await refreshRoomCache('user-1', '306559', '638851', 'token', 'refresh')

    const minStayByDate = Object.fromEntries(fakeClient.__table('availability_cache').map((row) => [row.date, row.min_stay]))
    expect(minStayByDate).toEqual({ '2026-12-16': 1, '2026-12-17': 2, '2026-12-18': 2 })
  })
})
