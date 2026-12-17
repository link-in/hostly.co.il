import { vi, describe, it, expect, beforeEach } from 'vitest'
import { createFakeSupabaseClient, type FakeSupabaseClient } from '@/__tests__/helpers/fakeSupabase'

let fakeClient: FakeSupabaseClient

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => fakeClient,
}))

import { getMinStayRule, ruleFromRow } from './minStayRuleStore'
import { DEFAULT_MIN_STAY_RULE } from '@/lib/dashboard/minStay'

beforeEach(() => {
  fakeClient = createFakeSupabaseClient({
    property_settings: [
      { user_id: 'user-1', property_id: '306559', weekend_min_stay: 3, midweek_min_stay: 2 },
      { user_id: 'user-2', property_id: '111111', weekend_min_stay: 4, midweek_min_stay: 4 },
    ],
  })
})

describe('getMinStayRule', () => {
  it('reads the rule of the user property', async () => {
    expect(await getMinStayRule('user-1', '306559')).toEqual({ weekendMinStay: 3, midweekMinStay: 2 })
  })

  it('returns the default rule for a property without settings', async () => {
    expect(await getMinStayRule('user-1', '999999')).toEqual(DEFAULT_MIN_STAY_RULE)
  })

  it('never reads another user settings for the same property id', async () => {
    expect(await getMinStayRule('user-1', '111111')).toEqual(DEFAULT_MIN_STAY_RULE)
  })

  it('returns the default rule without a property', async () => {
    expect(await getMinStayRule('user-1', undefined)).toEqual(DEFAULT_MIN_STAY_RULE)
  })

  it('returns the default rule when the table is missing (migration 012 not applied yet)', async () => {
    fakeClient = {
      from: () => ({
        select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'relation "property_settings" does not exist' } }) }) }) }),
      }),
      __table: () => [],
    } as unknown as FakeSupabaseClient
    expect(await getMinStayRule('user-1', '306559')).toEqual(DEFAULT_MIN_STAY_RULE)
  })

  it('returns the default rule when Supabase throws', async () => {
    fakeClient = {
      from: () => {
        throw new Error('connection lost')
      },
      __table: () => [],
    }
    expect(await getMinStayRule('user-1', '306559')).toEqual(DEFAULT_MIN_STAY_RULE)
  })
})

describe('ruleFromRow', () => {
  it('falls back to the default rule for an invalid row', () => {
    expect(ruleFromRow({ weekend_min_stay: 0, midweek_min_stay: 1 })).toEqual(DEFAULT_MIN_STAY_RULE)
    expect(ruleFromRow(null)).toEqual(DEFAULT_MIN_STAY_RULE)
  })
})
