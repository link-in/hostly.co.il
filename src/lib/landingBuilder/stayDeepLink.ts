import { z } from 'zod'
import { differenceInCalendarDays, parseISO } from 'date-fns'

/** Query parameters an AI assistant (or any link) can use to open a site on a stay. */
export const STAY_DEEP_LINK_PARAMS = { checkIn: 'checkin', checkOut: 'checkout', guests: 'guests' } as const

export const MAX_DEEP_LINK_NIGHTS = 60
export const MAX_DEEP_LINK_GUESTS = 30

export interface StayDeepLink {
  checkIn: string
  checkOut: string
  guests: number | null
}

export type SearchParams = Record<string, string | string[] | undefined>

const isoDateSchema = z.iso.date()
const guestsSchema = z.coerce.number().int().min(1).max(MAX_DEEP_LINK_GUESTS)

const firstValue = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

/** A malformed or partial link yields null (the page simply opens without a stay); a bad `guests` is dropped. */
export function parseStayDeepLink(params: SearchParams): StayDeepLink | null {
  const checkIn = isoDateSchema.safeParse(firstValue(params[STAY_DEEP_LINK_PARAMS.checkIn]))
  const checkOut = isoDateSchema.safeParse(firstValue(params[STAY_DEEP_LINK_PARAMS.checkOut]))
  if (!checkIn.success || !checkOut.success) return null

  const nights = differenceInCalendarDays(parseISO(checkOut.data), parseISO(checkIn.data))
  if (nights < 1 || nights > MAX_DEEP_LINK_NIGHTS) return null

  const guests = guestsSchema.safeParse(firstValue(params[STAY_DEEP_LINK_PARAMS.guests]))
  return { checkIn: checkIn.data, checkOut: checkOut.data, guests: guests.success ? guests.data : null }
}

/** RFC 6570-style template, as published in the site's structured data. */
export function buildStayDeepLinkTemplate(siteUrl: string): string {
  const { checkIn, checkOut, guests } = STAY_DEEP_LINK_PARAMS
  return `${siteUrl}/?${checkIn}={${checkIn}}&${checkOut}={${checkOut}}&${guests}={${guests}}`
}
