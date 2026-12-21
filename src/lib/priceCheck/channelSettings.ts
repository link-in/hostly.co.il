/**
 * The channel links of a room: where they are read from and how they are saved.
 * Stored per room under `users.onboarding_state.channelUrls`.
 */
import { resolveBeds24Tokens } from '@/lib/onboarding/tokens'
import { resolvePropertyChannels } from '@/lib/pricing/resolvePropertyChannels'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  buildDirectSiteUrl,
  normalizeChannelLinks,
  parseAirbnbListingId,
  parseBookingTarget,
  type ChannelLinks,
} from './channelTargets'
import type { ChannelSettings } from './types'

export interface RoomRef {
  userId: string
  propertyId: string | undefined
  roomId: string
}

/** Which of the links the reader can actually use. */
export function describeChannelSettings(
  urls: ChannelSettings['urls'],
  isAutoDetected: ChannelSettings['isAutoDetected'],
): ChannelSettings {
  return {
    urls,
    isAutoDetected,
    configured: {
      airbnb: parseAirbnbListingId(urls.airbnb) !== null,
      booking: parseBookingTarget(urls.booking) !== null,
      direct: buildDirectSiteUrl(urls.direct) !== null,
    },
  }
}

export async function loadChannelSettings(room: RoomRef): Promise<ChannelSettings> {
  const resolved = await resolvePropertyChannels({
    userId: room.userId,
    propertyId: room.propertyId,
    roomId: room.roomId,
    userTokens: await resolveBeds24Tokens(room.userId),
    skipPropertyName: true,
  })
  return describeChannelSettings(
    { airbnb: resolved.urls.airbnb ?? '', booking: resolved.urls.booking ?? '', direct: resolved.urls.direct ?? '' },
    resolved.isAutoDetected,
  )
}

type OnboardingState = Record<string, unknown>

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

/** Saves the links of one room and leaves the rest of the onboarding state as it was. */
export async function saveChannelLinks(
  room: Pick<RoomRef, 'userId' | 'roomId'>,
  links: ChannelLinks,
  now: Date = new Date(),
): Promise<{ ok: true; links: ChannelLinks } | { ok: false }> {
  const supabase = createServiceRoleClient()
  const { data, error: readError } = await supabase
    .from('users')
    .select('onboarding_state')
    .eq('id', room.userId)
    .maybeSingle()
  if (readError) return { ok: false }

  const state: OnboardingState = asRecord(data?.onboarding_state)
  const stored = normalizeChannelLinks(links)
  const nextState: OnboardingState = {
    ...state,
    channelUrls: { ...asRecord(state.channelUrls), [room.roomId]: { ...stored, updatedAt: now.toISOString() } },
  }

  const { error } = await supabase.from('users').update({ onboarding_state: nextState }).eq('id', room.userId)
  return error ? { ok: false } : { ok: true, links: stored }
}
