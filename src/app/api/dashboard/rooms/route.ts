import { NextResponse } from 'next/server'
import { requireDashboardUser, resolveRoomId, type DashboardScope } from '@/lib/auth/dashboardAccess'
import { parseCalendarUpdateBody, type CalendarUpdateEntry, type RoomCalendarUpdate } from '@/lib/dashboard/calendarUpdate'
import { fetchWithTokenRefresh } from '@/lib/beds24/tokenManager'
import { overlayAvailabilityCache, writeCacheAvailability, type PriceEntry } from '@/lib/availability/blocking'
import { detectAndMarkCreditError, isBeds24CreditError } from '@/lib/beds24/creditGuard'
import { describeBeds24Failure, hasBeds24Failure } from '@/lib/beds24/responseFailure'
import { resolveBeds24Tokens } from '@/lib/onboarding/tokens'
import { bookableInBeds24, extractAvailabilityMap, findUnappliedBlocks, formatShortDate, markUnsyncedBlocks } from '@/lib/availability/sync'

export const dynamic = 'force-dynamic'

const DEFAULT_BASE_URL = 'https://api.beds24.com/v2'

const getBaseUrl = () => process.env.BEDS24_API_BASE_URL ?? DEFAULT_BASE_URL

interface Beds24RoomCalendarUpdate {
  roomId: number
  propertyId: number
  calendar: CalendarUpdateEntry[]
}

const normalizeBooleanParam = (value: string | undefined) => {
  if (!value) {
    return undefined
  }
  const normalized = value.toLowerCase()
  if (normalized === 'true') {
    return '1'
  }
  if (normalized === 'false') {
    return '0'
  }
  return value
}

const buildDefaultRange = () => {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setFullYear(end.getFullYear() + 1) // 12 months ahead — covers all visible calendar cells
  const toDateString = (value: Date) => value.toISOString().slice(0, 10)
  return {
    startDate: toDateString(start),
    endDate: toDateString(end),
  }
}

const getString = (value: unknown, keys: string[]) => {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  for (const key of keys) {
    const candidate = (value as Record<string, unknown>)[key]
    if (typeof candidate === 'string') {
      return candidate
    }
    if (typeof candidate === 'number') {
      return String(candidate)
    }
  }
  return undefined
}

const getNumber = (value: unknown, keys: string[]) => {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  for (const key of keys) {
    const candidate = (value as Record<string, unknown>)[key]
    if (typeof candidate === 'number') {
      return candidate
    }
    if (typeof candidate === 'string') {
      const parsed = Number.parseFloat(candidate)
      if (!Number.isNaN(parsed)) {
        return parsed
      }
    }
  }
  return undefined
}

const normalizeDate = (value: Date) => {
  const normalized = new Date(value)
  normalized.setHours(0, 0, 0, 0)
  return normalized
}

const formatLocalDate = (value: Date) => {
  const year = value.getFullYear()
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const addDays = (value: Date, days: number) => {
  const next = new Date(value)
  next.setDate(next.getDate() + days)
  return next
}

const extractRowPrice = (row: unknown) => {
  const direct = getNumber(row, ['price', 'price1', 'rate', 'amount', 'basePrice'])
  if (direct !== undefined) {
    return direct
  }

  if (!row || typeof row !== 'object') {
    return undefined
  }

  const prices = (row as Record<string, unknown>).prices
  const priceKeys = ['price', 'price1', 'rate', 'amount', 'basePrice']

  if (prices && typeof prices === 'object') {
    const fromObject = getNumber(prices, priceKeys)
    if (fromObject !== undefined) {
      return fromObject
    }
  }

  if (Array.isArray(prices)) {
    for (const entry of prices) {
      const fromEntry = getNumber(entry, priceKeys)
      if (fromEntry !== undefined) {
        return fromEntry
      }
    }
  }

  return undefined
}

export async function GET(request: Request) {
  const access = await requireDashboardUser()
  if (!access.ok) return access.response
  const { session, scope } = access

  const propertyId = scope.propertyId
  // Allow client to override roomId via query param (multi-room support) — only for the user's own rooms
  const requestUrl = new URL(request.url)
  const room = resolveRoomId(scope, requestUrl.searchParams.get('roomId'))
  if (!room.ok) return room.response
  const roomId = room.roomId
  const includeAvailability = process.env.BEDS24_INCLUDE_AVAILABILITY

  if (!propertyId) {
    return NextResponse.json({ error: 'Missing propertyId — complete onboarding to set up your property.' }, { status: 400 })
  }

  const { startDate, endDate } = buildDefaultRange()
  const queryStartDate = process.env.BEDS24_INVENTORY_START_DATE ?? startDate
  const queryEndDate = process.env.BEDS24_INVENTORY_END_DATE ?? endDate

  const url = new URL(`${getBaseUrl()}/inventory/rooms/calendar`)
  const queryOverride = process.env.BEDS24_INVENTORY_QUERY
  if (queryOverride) {
    const params = new URLSearchParams(queryOverride)
    params.forEach((value, key) => {
      url.searchParams.set(key, value)
    })
  } else {
    url.searchParams.set('propertyId', propertyId)
    url.searchParams.set('startDate', queryStartDate)
    url.searchParams.set('endDate', queryEndDate)
    url.searchParams.set('includePrices', normalizeBooleanParam('true') ?? '1')
    url.searchParams.set('includeNumAvail', '1')
    url.searchParams.set('includeOverrides', '1')
    if (roomId) {
      url.searchParams.set('roomId', roomId)
    }
    if (includeAvailability) {
      url.searchParams.set('includeAvailability', normalizeBooleanParam(includeAvailability) ?? includeAvailability)
    }
  }

  // Prepare user-specific tokens if available (with DB fallback)
  const sessionTokens = session?.user?.beds24Token && session?.user?.beds24RefreshToken
    ? {
        accessToken: session.user.beds24Token,
        refreshToken: session.user.beds24RefreshToken,
      }
    : undefined
  const userTokens = sessionTokens ?? (session?.user?.id ? await resolveBeds24Tokens(session.user.id) : undefined)

  // Also fetch room base price from /inventory/rooms (fallback when calendar has no overrides)
  // Note: /inventory/rooms does not support roomId filter — fetch all and filter in code
  const roomsInfoUrl = new URL(`${getBaseUrl()}/inventory/rooms`)
  roomsInfoUrl.searchParams.set('propertyId', propertyId)

  // Fallback URL: try without propertyId when a specific roomId is given
  // (room may belong to a different property than the user's default)
  const fallbackUrl = roomId ? new URL(`${getBaseUrl()}/inventory/rooms/calendar`) : null
  if (fallbackUrl) {
    fallbackUrl.searchParams.set('roomId', roomId!)
    fallbackUrl.searchParams.set('startDate', queryStartDate)
    fallbackUrl.searchParams.set('endDate', queryEndDate)
    fallbackUrl.searchParams.set('includePrices', '1')
    fallbackUrl.searchParams.set('includeNumAvail', '1')
    fallbackUrl.searchParams.set('includeOverrides', '1')
  }

  // Also query Beds24 ground-truth availability endpoint /inventory/rooms/availability
  const availUrl = new URL(`${getBaseUrl()}/inventory/rooms/availability`)
  if (roomId) availUrl.searchParams.set('roomId', roomId)
  if (propertyId) availUrl.searchParams.set('propertyId', propertyId)
  availUrl.searchParams.set('startDate', queryStartDate)
  availUrl.searchParams.set('endDate', queryEndDate)

  try {
    const [response, roomsInfoRes, availRes] = await Promise.all([
      fetchWithTokenRefresh(url.toString(), {
        headers: { 'content-type': 'application/json' },
      }, userTokens, session?.user?.id),
      fetchWithTokenRefresh(roomsInfoUrl.toString(), {}, userTokens, session?.user?.id),
      fetchWithTokenRefresh(availUrl.toString(), {}, userTokens, session?.user?.id).catch(() => null),
    ])

    if (!response.ok) {
      await detectAndMarkCreditError(response, session?.user?.id)
      const details = await response.text()
      return NextResponse.json(
        { error: 'Beds24 request failed', status: response.status, details, requestUrl: url.toString() },
        { status: response.status === 402 ? 402 : 502 }
      )
    }

    let data = await response.json()
    let availMap: Record<string, boolean> = {}
    if (availRes && availRes.ok) {
      try {
        const availData = await availRes.json()
        availMap = extractAvailabilityMap(availData, roomId)
      } catch {
        // Non-fatal availability parse failure
      }
    }

    // If primary query returned empty and we have a fallback, retry without propertyId
    const primaryEmpty = Array.isArray(data?.data) ? data.data.length === 0 : !data?.data
    if (primaryEmpty && fallbackUrl) {
      if (process.env.NODE_ENV !== 'production') {
        console.log('[rooms GET] primary empty, retrying without propertyId:', fallbackUrl.toString())
      }
      const fallbackRes = await fetchWithTokenRefresh(fallbackUrl.toString(), {
        headers: { 'content-type': 'application/json' },
      }, userTokens, session?.user?.id)
      if (fallbackRes.ok) {
        const fallbackData = await fallbackRes.json()
        const fallbackHasData = Array.isArray(fallbackData?.data) ? fallbackData.data.length > 0 : !!fallbackData?.data
        if (fallbackHasData) {
          if (process.env.NODE_ENV !== 'production') {
            console.log('[rooms GET] fallback returned data:', JSON.stringify(fallbackData).slice(0, 500))
          }
          data = fallbackData
        }
      }
    }
    let roomsInfoData = null
    if (roomsInfoRes.ok) {
      roomsInfoData = await roomsInfoRes.json()
    } else if (process.env.NODE_ENV !== 'production') {
      const errText = await roomsInfoRes.text()
      console.log('[rooms GET] roomsInfo FAILED:', roomsInfoRes.status, errText.slice(0, 300))
    }

    if (process.env.NODE_ENV !== 'production') {
      console.log('[rooms GET] Beds24 URL:', url.toString())
      console.log('[rooms GET] raw Beds24 response (first 5000 chars):', JSON.stringify(data).slice(0, 5000))
      console.log('[rooms GET] roomsInfo response (first 1000 chars):', JSON.stringify(roomsInfoData).slice(0, 1000))
    }

    // Extract base price from room settings as fallback
    const roomsInfoList = Array.isArray(roomsInfoData?.data) ? roomsInfoData.data : []
    const matchingRoom = roomsInfoList.find((r: Record<string, unknown>) =>
      String(r.id ?? r.roomId) === String(roomId)
    )
    const basePrice: number | undefined =
      getNumber(matchingRoom, ['price', 'price1', 'basePrice', 'roomPrice', 'defaultPrice']) ??
      getNumber(matchingRoom?.prices, ['price', 'price1', 'basePrice']) ??
      undefined

    if (process.env.NODE_ENV !== 'production' && basePrice !== undefined) {
      console.log('[rooms GET] base price from room settings:', basePrice)
    }

    const rooms = Array.isArray(data?.data) ? data.data : []
  const calendarOnly = !rooms.length && data?.calendar ? [{ calendar: data.calendar }] : []
  const sourceRooms = rooms.length ? rooms : calendarOnly
  let prices: PriceEntry[] = sourceRooms.flatMap((room: unknown): PriceEntry[] => {
    const roomId = getString(room, ['roomId', 'id'])
    const rawCalendars = (room as Record<string, unknown>)?.calendar
    const calendars = Array.isArray(rawCalendars)
      ? (rawCalendars as unknown[])
      : (room && typeof room === 'object' && ('date' in room || 'day' in room || 'from' in room || 'startDate' in room || 'rows' in room))
      ? [room]
      : []

    return calendars.flatMap((calendar: unknown) => {
      const calendarId = getString(calendar, ['calendarId', 'id', 'roomId'])
      const rows = Array.isArray((calendar as Record<string, unknown>)?.rows)
        ? ((calendar as Record<string, unknown>).rows as unknown[])
        : []

      // Case 1: calendar item contains a rows[] array
      if (rows.length) {
        return rows.flatMap((row: unknown) => {
          const date = getString(row, ['date', 'day', 'startDate'])
          const price = extractRowPrice(row)
          const numAvail = getNumber(row, ['numAvail', 'avail', 'available', 'availability', 'units'])
          const override = getString(row, ['override'])
          const isBlackout = String(override ?? '').toLowerCase() === 'blackout'
          const isBlocked = isBlackout || (numAvail !== undefined && numAvail <= 0)
          const effectiveNumAvail = isBlocked ? 0 : (numAvail !== undefined ? numAvail : 1)

          // Skip entries with no date. Allow blocked entries (numAvail<=0 or blackout) even without a price.
          if (!date || (price === undefined && !isBlocked)) {
            return []
          }

          return [
            {
              date,
              price: price ?? 0,
              roomId: roomId ?? calendarId ?? null,
              numAvail: effectiveNumAvail,
            },
          ]
        })
      }

      // Case 2: calendar item is itself a single-day entry (date field directly on the object)
      const directDate = getString(calendar, ['date', 'day'])
      if (directDate) {
        const price = extractRowPrice(calendar)
        const numAvail = getNumber(calendar, ['numAvail', 'avail', 'available', 'availability', 'units'])
        const override = getString(calendar, ['override'])
        const isBlackout = String(override ?? '').toLowerCase() === 'blackout'
        const isBlocked = isBlackout || (numAvail !== undefined && numAvail <= 0)
        const effectiveNumAvail = isBlocked ? 0 : (numAvail !== undefined ? numAvail : 1)
        if (price === undefined && !isBlocked) return []
        return [
          {
            date: directDate,
            price: price ?? 0,
            roomId: roomId ?? calendarId ?? null,
            numAvail: effectiveNumAvail,
          },
        ]
      }

      // Case 3: calendar item is a date range (from / to)
      const from = getString(calendar, ['from', 'startDate'])
      const to = getString(calendar, ['to', 'endDate'])
      const price = extractRowPrice(calendar)
      const numAvail = getNumber(calendar, ['numAvail', 'avail', 'available', 'availability', 'units'])
      const override = getString(calendar, ['override'])
      const isBlackout = String(override ?? '').toLowerCase() === 'blackout'
      const isBlockedRange = isBlackout || (numAvail !== undefined && numAvail <= 0)
      const effectiveNumAvail = isBlockedRange ? 0 : (numAvail !== undefined ? numAvail : 1)

      if (!from || !to || (price === undefined && !isBlockedRange)) {
        return []
      }

      const start = normalizeDate(new Date(from))
      const end = normalizeDate(new Date(to))

      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        return []
      }

      const entries: { date: string; price: number; roomId: string | null; numAvail: number }[] = []
      let cursor = start
      while (cursor <= end) {
        entries.push({
          date: formatLocalDate(cursor),
          price: price ?? 0,
          roomId: roomId ?? calendarId ?? null,
          numAvail: effectiveNumAvail,
        })
        cursor = addDays(cursor, 1)
      }

      return entries
    })
  })

    // Merge Beds24 /inventory/rooms/availability ground-truth availability
    if (Object.keys(availMap).length > 0) {
      prices = prices.map((p) => {
        if (availMap[p.date] === false) {
          return { ...p, numAvail: 0 }
        }
        return p
      })

      const datesInPrices = new Set(prices.map((p) => p.date))
      for (const [date, isAvail] of Object.entries(availMap)) {
        if (isAvail === false && !datesInPrices.has(date)) {
          prices.push({
            date,
            price: basePrice ?? 0,
            roomId: roomId ?? null,
            numAvail: 0,
          })
        }
      }
    }

    // If no calendar overrides exist but we have a base price, fill the date range with it
    if (!prices.length && basePrice !== undefined && roomId) {
      const start = normalizeDate(new Date(queryStartDate))
      const end = normalizeDate(new Date(queryEndDate))
      const filled: typeof prices = []
      let cursor = start
      while (cursor <= end) {
        const dStr = formatLocalDate(cursor)
        const isAvail = availMap[dStr] !== false
        filled.push({
          date: dStr,
          price: basePrice,
          roomId,
          numAvail: isAvail ? 1 : 0,
        })
        cursor = addDays(cursor, 1)
      }
      const overlaidFilled = markUnsyncedBlocks(
        await overlayAvailabilityCache(filled, session?.user?.id, roomId),
        bookableInBeds24(filled, availMap),
      )
      overlaidFilled.sort((a, b) => a.date.localeCompare(b.date))
      return NextResponse.json({ prices: overlaidFilled, raw: data, basePriceUsed: true })
    }

    // Overlay numAvail from availability_cache so manually-blocked dates appear correctly.
    // Beds24 closures (blackouts, bookings, 0 units) are always preserved.
    const overlaidPrices = markUnsyncedBlocks(
      await overlayAvailabilityCache(prices, session?.user?.id, roomId),
      bookableInBeds24(prices, availMap),
    )
    overlaidPrices.sort((a, b) => a.date.localeCompare(b.date))
    return NextResponse.json({ prices: overlaidPrices, raw: data })
  } catch (error) {
    return NextResponse.json(
      {
        error: 'Failed to reach Beds24',
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 502 }
    )
  }
}

/** מצמיד לכל עדכון את הנכס של המשתמש ואת החדר, אחרי שנבדק שהחדר שלו. */
function buildBeds24CalendarPayload(
  updates: RoomCalendarUpdate[],
  scope: DashboardScope,
  propertyId: string,
): { ok: true; payload: Beds24RoomCalendarUpdate[] } | { ok: false; response: NextResponse } {
  const payload: Beds24RoomCalendarUpdate[] = []
  for (const update of updates) {
    const room = resolveRoomId(scope, update.roomId)
    if (!room.ok) return room
    if (!room.roomId) {
      return { ok: false, response: NextResponse.json({ error: 'לא מוגדר חדר בחשבון' }, { status: 400 }) }
    }
    payload.push({ roomId: Number(room.roomId), propertyId: Number(propertyId), calendar: update.calendar })
  }
  return { ok: true, payload }
}

export async function POST(request: Request) {
  const access = await requireDashboardUser()
  if (!access.ok) return access.response
  const { session, scope } = access

  const propertyId = scope.propertyId
  const defaultRoomId = scope.roomIds[0]
  if (!propertyId) {
    return NextResponse.json({ error: 'Missing propertyId — complete onboarding to set up your property.' }, { status: 400 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch (error) {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
  }

  // Only the fields the dashboard sends are accepted — nothing unvalidated reaches the live calendar.
  const parsed = parseCalendarUpdateBody(body)
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 })
  }

  const built = buildBeds24CalendarPayload(parsed.updates, scope, propertyId)
  if (!built.ok) return built.response
  const normalizedPayload = built.payload

  const url = new URL(`${getBaseUrl()}/inventory/rooms/calendar`)
  url.searchParams.set('propertyId', propertyId)

  console.log('[rooms POST] sending to Beds24 URL:', url.toString())
  console.log('[rooms POST] payload:', JSON.stringify(normalizedPayload))

  // Prepare user-specific tokens if available (with DB fallback)
  const sessionTokens = session?.user?.beds24Token && session?.user?.beds24RefreshToken
    ? {
        accessToken: session.user.beds24Token,
        refreshToken: session.user.beds24RefreshToken,
      }
    : undefined
  const userTokens = sessionTokens ?? (session?.user?.id ? await resolveBeds24Tokens(session.user.id) : undefined)

  try {
    const response = await fetchWithTokenRefresh(url.toString(), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify(normalizedPayload),
    }, userTokens, session?.user?.id)

    if (!response.ok) {
      await detectAndMarkCreditError(response, session?.user?.id)
      const details = await response.text()
      return NextResponse.json(
        { error: 'Beds24 request failed', status: response.status, details, requestUrl: url.toString() },
        { status: response.status === 402 ? 402 : 502 }
      )
    }

    // clone() כדי ש-detectAndMarkCreditError עדיין יוכל לקרוא את גוף התגובה
    const data = await response.clone().json()

    // Beds24 מחזירה 201 גם כשהעדכון נכשל (למשל "invalid roomId") — הכשל נמצא בגוף התגובה.
    // אסור להציג הצלחה ואסור לכתוב ל-availability_cache במקרה כזה.
    if (hasBeds24Failure(data)) {
      await detectAndMarkCreditError(response, session?.user?.id)
      return NextResponse.json(
        {
          error: `Beds24 דחתה את העדכון: ${describeBeds24Failure(data)}`,
          details: data,
          requestUrl: url.toString(),
        },
        { status: isBeds24CreditError(response.status, data) ? 402 : 502 }
      )
    }

    // Beds24 can accept the POST and still leave dates open on the channels.
    // Never report a block as done (or cache it) until Beds24 shows it closed.
    const unappliedBlocks = await findUnappliedBlocks(normalizedPayload, {
      userId: session?.user?.id,
      defaultRoomId,
      propertyId: propertyId ?? undefined,
    })
    const unappliedDates = Object.values(unappliedBlocks).flat().sort()
    if (unappliedDates.length) {
      console.error('[rooms POST] Beds24 accepted the block but dates are still open:', unappliedBlocks)
      return NextResponse.json(
        {
          error: `Beds24 לא סגרה את התאריכים ${unappliedDates.map(formatShortDate).join(', ')} — הם עדיין פתוחים להזמנה בערוצים. נסו שוב.`,
          unappliedBlocks,
        },
        { status: 502 }
      )
    }

    // Persist numAvail changes to availability_cache so the next GET reflects blocking state.
    // Beds24 calendar GET never returns numAvail, so we track it in Supabase.
    if (session?.user?.id) {
      await writeCacheAvailability(normalizedPayload, session.user.id, defaultRoomId, propertyId ?? undefined)
    }

    if (process.env.NODE_ENV !== 'production') {
      console.log('[rooms POST] Beds24 response:', JSON.stringify(data))
      return NextResponse.json({ data, debugPayload: normalizedPayload, requestUrl: url.toString() })
    }
    return NextResponse.json(data)
  } catch (error) {
    return NextResponse.json(
      {
        error: 'Failed to reach Beds24',
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 502 }
    )
  }
}
