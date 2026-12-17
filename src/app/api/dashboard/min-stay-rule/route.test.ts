import { vi, describe, it, expect, beforeEach } from 'vitest'
import { getServerSession } from 'next-auth'
import { getMinStayRule } from '@/lib/pricing/minStayRuleStore'
import { GET } from './route'

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('@/lib/auth/authOptions', () => ({ authOptions: {} }))
vi.mock('@/lib/pricing/minStayRuleStore', () => ({ getMinStayRule: vi.fn() }))

describe('GET /api/dashboard/min-stay-rule', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('answers 401 without a session', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce(null)

    const res = await GET()

    expect(res.status).toBe(401)
    expect(getMinStayRule).not.toHaveBeenCalled()
  })

  it('returns the rule of the user property', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: 'user-1', propertyId: '306559', roomId: '638851' } } as any)
    vi.mocked(getMinStayRule).mockResolvedValueOnce({ weekendMinStay: 3, midweekMinStay: 2 })

    const res = await GET()

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ rule: { weekendMinStay: 3, midweekMinStay: 2 } })
    expect(getMinStayRule).toHaveBeenCalledWith('user-1', '306559')
  })

  it('returns the default rule to a demo user without reading the database', async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: 'demo', isDemo: true } } as any)

    const res = await GET()

    expect(await res.json()).toEqual({ rule: { weekendMinStay: 2, midweekMinStay: 1 } })
    expect(getMinStayRule).not.toHaveBeenCalled()
  })
})
