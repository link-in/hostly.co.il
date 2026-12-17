import { vi, describe, it, expect, beforeEach } from 'vitest'
import { createFakeSupabaseClient, type FakeSupabaseClient } from '@/__tests__/helpers/fakeSupabase'

let fakeClient: FakeSupabaseClient

// vi.mock calls are hoisted above imports by Vitest, so `fakeClient` is
// referenced lazily inside the factory — it's only read once `blocking.ts`
// actually calls `createServiceRoleClient()` during a test, by which point
// `beforeEach` below has already assigned it.
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => fakeClient,
}))

import {
  expandDateRangeLocal,
  buildCacheRowsFromPayload,
  buildCacheUpdatesFromPayload,
  overlayAvailabilityCache,
  writeCacheAvailability,
} from './blocking'

beforeEach(() => {
  fakeClient = createFakeSupabaseClient({ availability_cache: [] })
})

// ─── expandDateRangeLocal ────────────────────────────────────────────────────
// Regression coverage for the off-by-one bug: parsing "2026-07-12" with
// `new Date(str)` treats it as UTC midnight, which rolls back to July 11
// once converted through `toISOString()` on a server running east of UTC.

describe('expandDateRangeLocal', () => {
  it('returns a single date for a same-day range, with no shift', () => {
    expect(expandDateRangeLocal('2026-07-12', '2026-07-12')).toEqual(['2026-07-12'])
  })

  it('expands a multi-day range inclusively', () => {
    expect(expandDateRangeLocal('2026-07-12', '2026-07-14')).toEqual([
      '2026-07-12',
      '2026-07-13',
      '2026-07-14',
    ])
  })

  it('handles ranges spanning a month boundary', () => {
    expect(expandDateRangeLocal('2026-07-30', '2026-08-02')).toEqual([
      '2026-07-30',
      '2026-07-31',
      '2026-08-01',
      '2026-08-02',
    ])
  })

  it('handles ranges spanning a year boundary', () => {
    expect(expandDateRangeLocal('2026-12-30', '2027-01-01')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ])
  })
})

// ─── buildCacheRowsFromPayload ───────────────────────────────────────────────

describe('buildCacheRowsFromPayload', () => {
  const NOW = '2026-07-04T20:00:00.000Z'

  it('expands a blocked date range into one row per date', () => {
    const payload = [
      { roomId: 638851, propertyId: 306559, calendar: [{ from: '2026-07-12', to: '2026-07-13', numAvail: 0, price1: 600 }] },
    ]
    const byRoom = buildCacheRowsFromPayload(payload, 'user-1', undefined, undefined, NOW)
    expect(byRoom['638851']).toHaveLength(2)
    expect(byRoom['638851'][0]).toMatchObject({
      user_id: 'user-1',
      room_id: '638851',
      property_id: '306559',
      date: '2026-07-12',
      num_avail: 0,
      price: 600,
      min_stay: 1,
    })
    expect(byRoom['638851'][1].date).toBe('2026-07-13')
  })

  it('treats override: "blackout" as num_avail: 0 and is_manual_block: true even if numAvail is omitted', () => {
    const payload = [
      { roomId: 638851, calendar: [{ from: '2026-07-20', to: '2026-07-20', override: 'blackout', price1: 500 }] },
    ]
    const byRoom = buildCacheRowsFromPayload(payload, 'user-1', undefined, undefined, NOW)
    expect(byRoom['638851']).toHaveLength(1)
    expect(byRoom['638851'][0]).toMatchObject({
      num_avail: 0,
      is_manual_block: true,
      price: 500,
    })
  })

  it('treats override: "none" as num_avail: 1 and is_manual_block: false', () => {
    const payload = [
      { roomId: 638851, calendar: [{ from: '2026-07-20', to: '2026-07-20', override: 'none', price1: 500 }] },
    ]
    const byRoom = buildCacheRowsFromPayload(payload, 'user-1', undefined, undefined, NOW)
    expect(byRoom['638851']).toHaveLength(1)
    expect(byRoom['638851'][0]).toMatchObject({
      num_avail: 1,
      is_manual_block: false,
    })
  })

  it('defaults price to 0 when price1 is absent (blocked with no price override)', () => {
    const payload = [{ roomId: 638851, calendar: [{ from: '2026-07-20', to: '2026-07-20', numAvail: 0 }] }]
    const byRoom = buildCacheRowsFromPayload(payload, 'user-1', undefined, undefined, NOW)
    expect(byRoom['638851'][0].price).toBe(0)
  })

  it('skips calendar entries with no numAvail (pure price/minStay updates)', () => {
    const payload = [{ roomId: 638851, calendar: [{ from: '2026-07-20', to: '2026-07-20', price1: 650 }] }]
    const byRoom = buildCacheRowsFromPayload(payload, 'user-1', undefined, undefined, NOW)
    expect(byRoom['638851'] ?? []).toHaveLength(0)
  })

  it('skips calendar entries with no from date', () => {
    const payload = [{ roomId: 638851, calendar: [{ numAvail: 0 }] }]
    const byRoom = buildCacheRowsFromPayload(payload, 'user-1', undefined, undefined, NOW)
    expect(byRoom['638851'] ?? []).toHaveLength(0)
  })

  it('falls back to defaultRoomId/propertyId when the payload item omits them', () => {
    const payload = [{ calendar: [{ from: '2026-07-12', to: '2026-07-12', numAvail: 1 }] }]
    const byRoom = buildCacheRowsFromPayload(payload, 'user-1', '638851', '306559', NOW)
    expect(byRoom['638851'][0]).toMatchObject({ room_id: '638851', property_id: '306559' })
  })

  it('groups rows separately per roomId across multiple payload items', () => {
    const payload = [
      { roomId: 1, calendar: [{ from: '2026-07-12', to: '2026-07-12', numAvail: 0 }] },
      { roomId: 2, calendar: [{ from: '2026-07-13', to: '2026-07-13', numAvail: 0 }] },
    ]
    const byRoom = buildCacheRowsFromPayload(payload, 'user-1', undefined, undefined, NOW)
    expect(Object.keys(byRoom).sort()).toEqual(['1', '2'])
  })
})

// ─── overlayAvailabilityCache ────────────────────────────────────────────────

describe('overlayAvailabilityCache', () => {
  const basePrices = [
    { date: '2026-07-11', price: 600, roomId: '638851', numAvail: 1 },
    { date: '2026-07-12', price: 600, roomId: '638851', numAvail: 1 },
  ]

  it('returns prices unchanged when userId is missing', async () => {
    const result = await overlayAvailabilityCache(basePrices, undefined, '638851')
    expect(result).toBe(basePrices)
  })

  it('returns prices unchanged when roomId is missing', async () => {
    const result = await overlayAvailabilityCache(basePrices, 'user-1', undefined)
    expect(result).toBe(basePrices)
  })

  it('returns prices unchanged when the cache has no rows for this room', async () => {
    const result = await overlayAvailabilityCache(basePrices, 'user-1', '638851')
    expect(result).toEqual(basePrices)
  })

  it('overlays a cached num_avail=0 onto a matching price entry', async () => {
    fakeClient = createFakeSupabaseClient({
      availability_cache: [
        { user_id: 'user-1', room_id: '638851', date: '2026-07-12', num_avail: 0 },
      ],
    })
    const result = await overlayAvailabilityCache(basePrices, 'user-1', '638851')
    const july12 = result.find((p) => p.date === '2026-07-12')
    expect(july12?.numAvail).toBe(0)
    const july11 = result.find((p) => p.date === '2026-07-11')
    expect(july11?.numAvail).toBe(1) // untouched
  })

  it('injects a synthetic blocked entry when Beds24 never returned a price for that date', async () => {
    // Regression: Beds24 GET never returns entries with no price override, so a
    // manually-blocked date with no price1 would otherwise vanish from the response.
    fakeClient = createFakeSupabaseClient({
      availability_cache: [
        { user_id: 'user-1', room_id: '638851', date: '2026-09-01', num_avail: 0 },
      ],
    })
    const result = await overlayAvailabilityCache(basePrices, 'user-1', '638851')
    const injected = result.find((p) => p.date === '2026-09-01')
    expect(injected).toMatchObject({ date: '2026-09-01', price: 0, numAvail: 0, roomId: '638851' })
  })

  it('does not inject a synthetic entry when the cached date is already present', async () => {
    fakeClient = createFakeSupabaseClient({
      availability_cache: [
        { user_id: 'user-1', room_id: '638851', date: '2026-07-12', num_avail: 0 },
      ],
    })
    const result = await overlayAvailabilityCache(basePrices, 'user-1', '638851')
    expect(result).toHaveLength(basePrices.length)
  })

  it('does NOT overwrite Beds24 blocked dates (numAvail: 0) with stale cached num_avail: 1', async () => {
    // Regression for production bug: Beds24 has dates blocked (blackout or 0 units),
    // but availability_cache has stale rows with num_avail: 1.
    // Beds24 closures must NEVER be reopened by stale cache rows!
    const beds24BlockedPrices = [
      { date: '2026-10-22', price: 700, roomId: '638851', numAvail: 0 },
      { date: '2026-10-23', price: 700, roomId: '638851', numAvail: 0 },
      { date: '2026-10-25', price: 500, roomId: '638851', numAvail: 1 },
    ]
    fakeClient = createFakeSupabaseClient({
      availability_cache: [
        { user_id: 'user-1', room_id: '638851', date: '2026-10-22', num_avail: 1, is_manual_block: false },
        { user_id: 'user-1', room_id: '638851', date: '2026-10-23', num_avail: 1, is_manual_block: false },
        { user_id: 'user-1', room_id: '638851', date: '2026-10-25', num_avail: 1, is_manual_block: false },
      ],
    })
    const result = await overlayAvailabilityCache(beds24BlockedPrices, 'user-1', '638851')
    const oct22 = result.find((p) => p.date === '2026-10-22')
    const oct23 = result.find((p) => p.date === '2026-10-23')
    const oct25 = result.find((p) => p.date === '2026-10-25')

    expect(oct22?.numAvail).toBe(0)
    expect(oct23?.numAvail).toBe(0)
    expect(oct25?.numAvail).toBe(1)
  })

  it('falls back to the original prices if the Supabase call throws', async () => {
    fakeClient = {
      from: () => {
        throw new Error('connection lost')
      },
      __table: () => [],
    }
    const result = await overlayAvailabilityCache(basePrices, 'user-1', '638851')
    expect(result).toBe(basePrices)
  })
})

// ─── writeCacheAvailability ──────────────────────────────────────────────────

describe('writeCacheAvailability', () => {
  it('inserts new rows for a freshly-blocked date range', async () => {
    const payload = [{ roomId: 638851, calendar: [{ from: '2026-07-12', to: '2026-07-13', numAvail: 0, price1: 600 }] }]
    await writeCacheAvailability(payload, 'user-1', undefined, undefined)
    const rows = fakeClient.__table('availability_cache')
    expect(rows).toHaveLength(2)
    expect(rows.map((r) => r.date).sort()).toEqual(['2026-07-12', '2026-07-13'])
    expect(rows[0]).toMatchObject({ num_avail: 0 })
  })

  it('preserves the price of an already-cached date when only num_avail changes (unblock)', async () => {
    // Regression: unblocking (numAvail:1, no price1 change) must not zero out
    // a price that was previously set via a full block-with-price write.
    fakeClient = createFakeSupabaseClient({
      availability_cache: [
        { user_id: 'user-1', room_id: '638851', date: '2026-07-12', num_avail: 0, price: 450, min_stay: 2, cached_at: 'x', is_manual_block: true },
      ],
    })
    const payload = [{ roomId: 638851, calendar: [{ from: '2026-07-12', to: '2026-07-12', numAvail: 1, override: 'none', price1: 450 }] }]
    await writeCacheAvailability(payload, 'user-1', undefined, undefined)
    const rows = fakeClient.__table('availability_cache')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ num_avail: 1, price: 450, min_stay: 2, is_manual_block: false })
  })

  it('updates is_manual_block to true when an existing row is manually blocked', async () => {
    // Regression for HOS-31: updating an existing row to blocked must update is_manual_block: true
    // so subsequent cache refreshes do not overwrite it back to num_avail: 1.
    fakeClient = createFakeSupabaseClient({
      availability_cache: [
        { user_id: 'user-1', room_id: '638851', date: '2026-07-12', num_avail: 1, price: 500, min_stay: 1, cached_at: 'old', is_manual_block: false },
      ],
    })
    const payload = [
      { roomId: 638851, calendar: [{ from: '2026-07-12', to: '2026-07-12', numAvail: 0, override: 'blackout', price1: 500 }] },
    ]
    await writeCacheAvailability(payload, 'user-1', undefined, undefined)
    const rows = fakeClient.__table('availability_cache')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ num_avail: 0, is_manual_block: true })
  })

  it('does not throw and leaves the cache untouched when the payload has no numAvail entries', async () => {
    const payload = [{ roomId: 638851, calendar: [{ from: '2026-07-12', to: '2026-07-12', price1: 600 }] }]
    await expect(writeCacheAvailability(payload, 'user-1', undefined, undefined)).resolves.toEqual({ ok: true })
    expect(fakeClient.__table('availability_cache')).toHaveLength(0)
  })

  it('reports a thrown Supabase error instead of throwing (the caller decides)', async () => {
    fakeClient = {
      from: () => {
        throw new Error('connection lost')
      },
      __table: () => [],
    }
    const payload = [{ roomId: 638851, calendar: [{ from: '2026-07-12', to: '2026-07-12', numAvail: 0 }] }]
    await expect(writeCacheAvailability(payload, 'user-1', undefined, undefined)).resolves.toEqual({ ok: false, errors: ['connection lost'] })
  })

  it('reports an error Supabase returns (it does not throw) per room', async () => {
    const failing = {
      update: () => failing,
      upsert: () => Promise.resolve({ error: { message: 'permission denied' } }),
      eq: () => failing,
      in: () => Promise.resolve({ error: { message: 'permission denied' } }),
    }
    fakeClient = { from: () => failing, __table: () => [] } as unknown as typeof fakeClient
    const payload = [{ roomId: 638851, calendar: [{ from: '2026-07-12', to: '2026-07-12', numAvail: 0 }] }]
    const result = await writeCacheAvailability(payload, 'user-1', undefined, undefined)
    expect(result).toEqual({ ok: false, errors: ['update room 638851: permission denied', 'insert room 638851: permission denied'] })
  })
})

describe('buildCacheUpdatesFromPayload', () => {
  it('keeps only the fields each entry set', () => {
    const payload = [{
      roomId: 638851,
      calendar: [
        { from: '2027-01-07', to: '2027-01-08', price1: 650, minStay: 2 },
        { from: '2027-01-09', to: '2027-01-09', numAvail: 0, override: 'blackout' },
      ],
    }]
    expect(buildCacheUpdatesFromPayload(payload, undefined)).toEqual({
      '638851': [
        { fields: { price: 650, min_stay: 2 }, dates: ['2027-01-07', '2027-01-08'] },
        { fields: { num_avail: 0, is_manual_block: true }, dates: ['2027-01-09'] },
      ],
    })
  })

  it('merges entries with identical fields into one group', () => {
    const payload = [{
      roomId: 638851,
      calendar: [
        { from: '2027-01-03', to: '2027-01-06', price1: 400, minStay: 1 },
        { from: '2027-01-10', to: '2027-01-10', price1: 400, minStay: 1 },
      ],
    }]
    const groups = buildCacheUpdatesFromPayload(payload, undefined)['638851']
    expect(groups).toHaveLength(1)
    expect(groups[0].dates).toEqual(['2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-10'])
  })

  it('ignores a zero price, so a block without a known price never zeroes the cached one', () => {
    const payload = [{ roomId: 638851, calendar: [{ from: '2027-01-09', numAvail: 1, override: 'none', price1: 0 }] }]
    expect(buildCacheUpdatesFromPayload(payload, undefined)['638851'][0].fields).toEqual({ num_avail: 1, is_manual_block: false })
  })
})

describe('writeCacheAvailability — price and minimum stay', () => {
  const cachedRow = (date: string, extra: Record<string, unknown> = {}) => ({
    user_id: 'user-1', room_id: '638851', date, num_avail: 1, price: 400, min_stay: 1, cached_at: 'old', is_manual_block: false, ...extra,
  })

  it('updates the cached price and minimum stay of a pure price entry, without touching availability', async () => {
    fakeClient = createFakeSupabaseClient({
      availability_cache: [cachedRow('2027-01-07', { num_avail: 0, is_manual_block: true }), cachedRow('2027-01-08')],
    })
    const payload = [{ roomId: 638851, calendar: [{ from: '2027-01-07', to: '2027-01-08', price1: 650, minStay: 2 }] }]

    await writeCacheAvailability(payload, 'user-1', undefined, undefined)

    const rows = fakeClient.__table('availability_cache')
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.date === '2027-01-07')).toMatchObject({ price: 650, min_stay: 2, num_avail: 0, is_manual_block: true })
    expect(rows.find((r) => r.date === '2027-01-08')).toMatchObject({ price: 650, min_stay: 2, num_avail: 1 })
  })

  it('applies each entry its own availability in a mixed batch', async () => {
    fakeClient = createFakeSupabaseClient({ availability_cache: [cachedRow('2027-01-09'), cachedRow('2027-01-10', { num_avail: 0, is_manual_block: true })] })
    const payload = [{
      roomId: 638851,
      calendar: [
        { from: '2027-01-09', numAvail: 0, override: 'blackout' },
        { from: '2027-01-10', numAvail: 1, override: 'none' },
      ],
    }]

    await writeCacheAvailability(payload, 'user-1', undefined, undefined)

    const rows = fakeClient.__table('availability_cache')
    expect(rows.find((r) => r.date === '2027-01-09')).toMatchObject({ num_avail: 0, is_manual_block: true })
    expect(rows.find((r) => r.date === '2027-01-10')).toMatchObject({ num_avail: 1, is_manual_block: false })
  })

  it('inserts a new blocked date with the minimum stay that was sent', async () => {
    const payload = [{ roomId: 638851, calendar: [{ from: '2027-01-08', numAvail: 0, override: 'blackout', price1: 650, minStay: 2 }] }]

    await writeCacheAvailability(payload, 'user-1', undefined, '306559')

    expect(fakeClient.__table('availability_cache')).toEqual([
      expect.objectContaining({ date: '2027-01-08', price: 650, min_stay: 2, num_avail: 0, property_id: '306559' }),
    ])
  })
})
