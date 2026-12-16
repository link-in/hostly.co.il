import { vi, describe, it, expect, beforeEach } from 'vitest'
import { getServerSession } from 'next-auth'
import { buildDashboardScope, requireDashboardUser, resolveRoomId, type DashboardScope } from './dashboardAccess'

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('@/lib/auth/authOptions', () => ({ authOptions: {} }))

const scope: DashboardScope = { userId: 'user-1', propertyId: '306559', roomIds: ['638851', '672381'] }

describe('requireDashboardUser', () => {
  beforeEach(() => {
    vi.mocked(getServerSession).mockReset()
  })

  it('rejects a request without a session with 401', async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)

    const access = await requireDashboardUser()

    expect(access.ok).toBe(false)
    if (!access.ok) expect(access.response.status).toBe(401)
  })

  it('rejects a session without a user id with 401', async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { email: 'someone@example.com' } } as never)

    const access = await requireDashboardUser()

    expect(access.ok).toBe(false)
  })

  it('never falls back to the environment property or room', async () => {
    vi.stubEnv('BEDS24_PROPERTY_ID', '306559')
    vi.stubEnv('BEDS24_ROOM_ID', '638851')
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: 'user-2', propertyId: '', roomId: '' } } as never)

    const access = await requireDashboardUser()

    expect(access.ok).toBe(true)
    if (access.ok) expect(access.scope).toEqual({ userId: 'user-2', propertyId: undefined, roomIds: [] })
    vi.unstubAllEnvs()
  })

  it('returns the user scope for a logged-in user', async () => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: 'user-1', propertyId: '306559', roomId: '638851:נוף הרים,672381:גן' },
    } as never)

    const access = await requireDashboardUser()

    expect(access.ok).toBe(true)
    if (access.ok) expect(access.scope).toEqual(scope)
  })
})

describe('buildDashboardScope', () => {
  it('treats a missing property and room as not configured', () => {
    expect(buildDashboardScope({ id: 'user-1' } as never)).toEqual({ userId: 'user-1', propertyId: undefined, roomIds: [] })
  })
})

describe('resolveRoomId', () => {
  it.each([undefined, null, '', '   '])('falls back to the first room of the user when the request has %j', (requested) => {
    expect(resolveRoomId(scope, requested)).toEqual({ ok: true, roomId: '638851' })
  })

  it('returns no room when the user has none configured', () => {
    expect(resolveRoomId({ ...scope, roomIds: [] }, undefined)).toEqual({ ok: true, roomId: undefined })
  })

  it.each([672381, '672381', ' 672381 ', '672381:גן'])('accepts the user room %j', (requested) => {
    expect(resolveRoomId(scope, requested)).toEqual({ ok: true, roomId: '672381' })
  })

  it('accepts the raw room field of the account and picks its first room', () => {
    expect(resolveRoomId(scope, '638851:נוף הרים,672381:גן')).toEqual({ ok: true, roomId: '638851' })
  })

  it.each([999999, '999999', 'abc', '999999,638851'])('rejects the foreign room %j with 403', (requested) => {
    const result = resolveRoomId(scope, requested)

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(403)
  })

  it('rejects any explicit room when the user has no rooms', () => {
    expect(resolveRoomId({ ...scope, roomIds: [] }, '638851').ok).toBe(false)
  })
})
