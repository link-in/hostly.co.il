/**
 * Browser-side calls to the price-check routes. Every response is validated
 * before the page uses it.
 */
import type { z } from 'zod'
import type { NightlyRate } from '@/lib/landingBuilder/availability/nightlyRates'
import type { ChannelLinks } from '../channelTargets'
import type { StayQuery } from '../stay'
import {
  beds24QuoteSchema,
  channelReadingSchema,
  channelSettingsSchema,
  priceCheckCalendarSchema,
  type Beds24Quote,
  type ChannelId,
  type ChannelReading,
  type ChannelSettings,
} from '../types'

const BASE = '/api/dashboard/price-check'
const GENERIC_ERROR = 'הבקשה נכשלה. נסו שוב.'

async function errorMessage(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null)
  const message = body && typeof body === 'object' ? (body as { error?: unknown }).error : undefined
  return typeof message === 'string' && message ? message : GENERIC_ERROR
}

async function requestJson<T>(schema: z.ZodType<T>, url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  if (!response.ok) throw new Error(await errorMessage(response))
  const parsed = schema.safeParse(await response.json().catch(() => null))
  if (!parsed.success) throw new Error('התקבלה תשובה לא צפויה מהשרת.')
  return parsed.data
}

const postJson = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

const roomQuery = (roomId: string | undefined): string => (roomId ? `roomId=${encodeURIComponent(roomId)}` : '')

export async function fetchPriceCalendar(roomId: string | undefined): Promise<NightlyRate[]> {
  const { nights } = await requestJson(priceCheckCalendarSchema, `${BASE}/calendar?${roomQuery(roomId)}`)
  return nights
}

export function fetchBeds24Quote(roomId: string | undefined, stay: StayQuery): Promise<Beds24Quote> {
  const params = new URLSearchParams({
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    adults: String(stay.adults),
    children: String(stay.children),
  })
  if (roomId) params.set('roomId', roomId)
  return requestJson(beds24QuoteSchema, `${BASE}/quote?${params.toString()}`)
}

export function fetchChannelReading(roomId: string | undefined, channel: ChannelId, stay: StayQuery): Promise<ChannelReading> {
  return requestJson(channelReadingSchema, `${BASE}/read`, postJson({ ...stay, channel, roomId }))
}

export function fetchChannelSettings(roomId: string | undefined): Promise<ChannelSettings> {
  return requestJson(channelSettingsSchema, `${BASE}/channel-urls?${roomQuery(roomId)}`)
}

export function saveChannelSettings(roomId: string | undefined, links: ChannelLinks): Promise<ChannelSettings> {
  return requestJson(channelSettingsSchema, `${BASE}/channel-urls`, postJson({ ...links, roomId }))
}
