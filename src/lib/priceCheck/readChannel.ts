/**
 * Reads the price one channel shows for a stay and reports honestly what
 * happened. A reading never holds a number Hostly worked out on its own for
 * Airbnb or Booking: either the site showed the price, or there is none.
 */
import { getRoomAvailability } from '@/lib/landingBuilder/availability/serverAvailability'
import { loadChannelSettings, type RoomRef } from './channelSettings'
import {
  buildAirbnbStayUrl,
  buildBookingStayUrl,
  buildDirectSiteUrl,
  parseAirbnbListingId,
  parseBookingTarget,
} from './channelTargets'
import { readAirbnb } from './readers/airbnbReader'
import { readBooking } from './readers/bookingReader'
import { BrowserUnavailableError } from './readers/browser'
import { quoteDirectSite } from './readers/directParse'
import { launchFailureCode } from './readers/launchFailure'
import type { SiteParse } from './readers/siteParse'
import type { StayQuery } from './stay'
import type { ChannelId, ChannelReading, ChannelSettings, ReadingSource } from './types'

export interface ReadChannelRequest extends RoomRef {
  channel: ChannelId
  stay: StayQuery
}

export interface ReadChannelDeps {
  loadSettings: (room: RoomRef) => Promise<ChannelSettings>
  readAirbnb: (url: string, stay: StayQuery) => Promise<SiteParse>
  readBooking: (url: string, stay: StayQuery) => Promise<SiteParse>
  readDirect: (room: RoomRef, stay: StayQuery) => Promise<SiteParse>
  now: () => Date
}

const defaultDeps: ReadChannelDeps = {
  loadSettings: loadChannelSettings,
  readAirbnb,
  readBooking,
  readDirect: async (room, stay) =>
    quoteDirectSite(await getRoomAvailability({ userId: room.userId, roomId: room.roomId }), stay),
  now: () => new Date(),
}

interface ChannelPlan {
  source: ReadingSource
  /** The page to open, or null when the channel has no usable link. */
  url: string | null
  missingLinkMessage: string
  read: (url: string) => Promise<SiteParse>
}

function planFor(request: ReadChannelRequest, settings: ChannelSettings, deps: ReadChannelDeps): ChannelPlan {
  const { channel, stay } = request
  if (channel === 'airbnb') {
    const listingId = parseAirbnbListingId(settings.urls.airbnb)
    return {
      source: 'browser',
      url: listingId ? buildAirbnbStayUrl(listingId, stay) : null,
      missingLinkMessage: 'לא הוגדר קישור לעמוד הנכס ב-Airbnb.',
      read: (url) => deps.readAirbnb(url, stay),
    }
  }
  if (channel === 'booking') {
    const target = parseBookingTarget(settings.urls.booking)
    return {
      source: 'browser',
      url: target ? buildBookingStayUrl(target, stay) : null,
      missingLinkMessage: 'לא הוגדר קישור מלא לעמוד הנכס ב-Booking.',
      read: (url) => deps.readBooking(url, stay),
    }
  }
  return {
    source: 'site_data',
    url: buildDirectSiteUrl(settings.urls.direct),
    missingLinkMessage: 'לא נמצא אתר הזמנות ישיר לנכס.',
    read: () => deps.readDirect(request, stay),
  }
}

function failureMessage(error: unknown): string {
  if (error instanceof BrowserUnavailableError) {
    return `הדפדפן של הקורא לא הופעל בשרת, ולכן האתר לא נקרא. קוד: ${launchFailureCode(error.cause)}`
  }
  if (error instanceof Error && error.name === 'TimeoutError') return 'האתר לא נטען בזמן.'
  return 'הקריאה מהאתר נכשלה.'
}

/** For the server log only: the failure and, when there is one, what caused it. */
function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  return error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message
}

async function runPlan(plan: ChannelPlan, url: string, channel: ChannelId): Promise<SiteParse> {
  try {
    return await plan.read(url)
  } catch (error) {
    console.error(`[PriceCheck] Reading ${channel} failed:`, describeFailure(error))
    return { status: 'failed', total: null, priceText: null, message: failureMessage(error) }
  }
}

export async function readChannel(request: ReadChannelRequest, deps: ReadChannelDeps = defaultDeps): Promise<ChannelReading> {
  const started = deps.now()
  const plan = planFor(request, await deps.loadSettings(request), deps)
  const parse: SiteParse | null = plan.url ? await runPlan(plan, plan.url, request.channel) : null
  const finished = deps.now()

  return {
    channel: request.channel,
    status: parse?.status ?? 'not_configured',
    source: plan.source,
    total: parse?.total ?? null,
    totalWithVat: parse?.totalWithVat ?? null,
    extraCharges: parse?.extraCharges ?? null,
    priceText: parse?.priceText ?? null,
    extraText: parse?.extraText ?? null,
    offers: parse?.offers ?? [],
    message: parse ? parse.message : plan.missingLinkMessage,
    url: plan.url,
    readAt: finished.toISOString(),
    durationMs: finished.getTime() - started.getTime(),
  }
}
