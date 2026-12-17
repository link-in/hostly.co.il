import { vi, describe, it, expect, beforeEach } from 'vitest'

const insert = vi.fn()
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: () => ({ insert }) }) }))

import { logBeds24Write } from './writeLog'

const entry = {
  userId: 'user-1',
  source: 'dashboard.rooms',
  method: 'POST',
  path: '/inventory/rooms/calendar',
  httpStatus: 201,
  success: true,
  credits: { limit: 100, remaining: 70, resetsInSeconds: 200, requestCost: 2, observedAt: 0 },
  payload: [{ roomId: 1 }],
}

describe('logBeds24Write', () => {
  beforeEach(() => insert.mockReset())

  it('writes one row with the credits and the payload', async () => {
    insert.mockResolvedValueOnce({ error: null })
    await logBeds24Write(entry)
    expect(insert).toHaveBeenCalledWith({
      user_id: 'user-1', source: 'dashboard.rooms', method: 'POST', path: '/inventory/rooms/calendar', http_status: 201,
      success: true, error: null, request_cost: 2, credits_remaining: 70, payload: [{ roomId: 1 }],
    })
  })

  it('never throws, whether Supabase returns an error or throws', async () => {
    insert.mockResolvedValueOnce({ error: { message: 'relation does not exist' } })
    await expect(logBeds24Write(entry)).resolves.toBeUndefined()
    insert.mockRejectedValueOnce(new Error('down'))
    await expect(logBeds24Write(entry)).resolves.toBeUndefined()
  })
})
