import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveBeds24Tokens } from '@/lib/onboarding/tokens'
import { resolvePropertyChannels } from '@/lib/pricing/resolvePropertyChannels'
import { describeChannelSettings, loadChannelSettings, saveChannelLinks } from './channelSettings'

const db = vi.hoisted(() => ({
  state: null as unknown,
  readError: null as unknown,
  writeError: null as unknown,
  updates: [] as { values: Record<string, unknown>; userId: string }[],
}))

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { onboarding_state: db.state }, error: db.readError }) }),
      }),
      update: (values: Record<string, unknown>) => ({
        eq: async (_column: string, userId: string) => {
          db.updates.push({ values, userId })
          return { error: db.writeError }
        },
      }),
    }),
  }),
}))
vi.mock('@/lib/onboarding/tokens', () => ({ resolveBeds24Tokens: vi.fn() }))
vi.mock('@/lib/pricing/resolvePropertyChannels', () => ({ resolvePropertyChannels: vi.fn() }))

const NOW = new Date('2026-12-21T10:00:00.000Z')
const room = { userId: 'user-1', propertyId: 'prop-1', roomId: '100' }
const NOT_AUTO = { airbnb: false, booking: false, direct: false }

describe('describeChannelSettings', () => {
  it('marks which links the reader can use', () => {
    const settings = describeChannelSettings(
      { airbnb: '1234567890', booking: 'some-place', direct: 'my-place.co.il' },
      { airbnb: true, booking: false, direct: false },
    )
    expect(settings.configured).toEqual({ airbnb: true, booking: false, direct: true })
    expect(settings.isAutoDetected.airbnb).toBe(true)
  })
})

describe('loadChannelSettings', () => {
  it('resolves the links of the room without the Beds24 name lookup', async () => {
    vi.mocked(resolveBeds24Tokens).mockResolvedValue(undefined)
    vi.mocked(resolvePropertyChannels).mockResolvedValue({
      urls: { airbnb: '1234567890', direct: 'my-place' },
      propertyName: '',
      isAutoDetected: { airbnb: true, booking: false, direct: true },
    })

    const settings = await loadChannelSettings(room)

    expect(resolvePropertyChannels).toHaveBeenCalledWith({
      userId: 'user-1',
      propertyId: 'prop-1',
      roomId: '100',
      userTokens: undefined,
      skipPropertyName: true,
    })
    expect(settings.urls).toEqual({ airbnb: '1234567890', booking: '', direct: 'my-place' })
    expect(settings.configured).toEqual({ airbnb: true, booking: false, direct: true })
  })
})

describe('saveChannelLinks', () => {
  beforeEach(() => {
    db.state = null
    db.readError = null
    db.writeError = null
    db.updates = []
  })

  it('saves the links of the room and keeps the rest of the state', async () => {
    db.state = { steps: { pricing: { done: true } }, channelUrls: { '200': { airbnb: '999999', booking: '', direct: '' } } }

    const result = await saveChannelLinks(
      room,
      { airbnb: '1234567890', booking: 'https://www.booking.com/hotel/il/some-place.he.html?sid=secret', direct: 'my-place.co.il' },
      NOW,
    )

    expect(result).toEqual({
      ok: true,
      links: { airbnb: '1234567890', booking: 'https://www.booking.com/hotel/il/some-place.html', direct: 'my-place.co.il' },
    })
    expect(db.updates).toEqual([
      {
        userId: 'user-1',
        values: {
          onboarding_state: {
            steps: { pricing: { done: true } },
            channelUrls: {
              '200': { airbnb: '999999', booking: '', direct: '' },
              '100': {
                airbnb: '1234567890',
                booking: 'https://www.booking.com/hotel/il/some-place.html',
                direct: 'my-place.co.il',
                updatedAt: NOW.toISOString(),
              },
            },
          },
        },
      },
    ])
  })

  it('starts a fresh state when the user has none', async () => {
    const result = await saveChannelLinks(room, { airbnb: '', booking: '', direct: '' }, NOW)

    expect(result.ok).toBe(true)
    expect(db.updates[0].values).toEqual({
      onboarding_state: { channelUrls: { '100': { airbnb: '', booking: '', direct: '', updatedAt: NOW.toISOString() } } },
    })
  })

  it('writes nothing when the current state cannot be read (it would be overwritten)', async () => {
    db.readError = { message: 'down' }

    expect(await saveChannelLinks(room, { airbnb: '', booking: '', direct: '' }, NOW)).toEqual({ ok: false })
    expect(db.updates).toEqual([])
  })

  it('reports a failed write', async () => {
    db.writeError = { message: 'down' }

    expect(await saveChannelLinks(room, { airbnb: '', booking: '', direct: '' }, NOW)).toEqual({ ok: false })
  })
})
