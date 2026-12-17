import { NextResponse } from 'next/server'
import { requireDashboardUser, resolveRoomId, type DashboardScope } from '@/lib/auth/dashboardAccess'
import { parseCalendarUpdateBody, type CalendarUpdateEntry, type RoomCalendarUpdate } from '@/lib/dashboard/calendarUpdate'
import { overlayAvailabilityCache, writeCacheAvailability, type PriceEntry } from '@/lib/availability/blocking'
import { callBeds24 } from '@/lib/beds24/client'
import { resolveBeds24Tokens } from '@/lib/onboarding/tokens'
import { effectiveNumAvail, isClosedDay, parseBeds24Calendar } from '@/lib/beds24/calendar'
import { buildHorizonRange, expandIsoDateRange } from '@/lib/dates/isoDate'
import { bookableInBeds24, extractAvailabilityMap, findUnappliedBlocks, formatShortDate, markUnsyncedBlocks } from '@/lib/availability/sync'

export const dynamic = 'force-dynamic'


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

  // 12 months ahead — covers all visible calendar cells
  const { startDate, endDate } = buildHorizonRange(12)
  const queryStartDate = process.env.BEDS24_INVENTORY_START_DATE ?? startDate
  const queryEndDate = process.env.BEDS24_INVENTORY_END_DATE ?? endDate

  const queryOverride = process.env.BEDS24_INVENTORY_QUERY
  const calendarParams: Record<string, string | undefined> = queryOverride
    ? Object.fromEntries(new URLSearchParams(queryOverride))
    : {
        propertyId,
        startDate: queryStartDate,
        endDate: queryEndDate,
        includePrices: normalizeBooleanParam('true') ?? '1',
        includeNumAvail: '1',
        includeOverrides: '1',
        roomId: roomId || undefined,
        includeAvailability: includeAvailability
          ? normalizeBooleanParam(includeAvailability) ?? includeAvailability
          : undefined,
      }

  // Prepare user-specific tokens if available (with DB fallback)
  const sessionTokens = session?.user?.beds24Token && session?.user?.beds24RefreshToken
    ? {
        accessToken: session.user.beds24Token,
        refreshToken: session.user.beds24RefreshToken,
      }
    : undefined
  const userTokens = sessionTokens ?? (session?.user?.id ? await resolveBeds24Tokens(session.user.id) : undefined)
  const ctx = { userId: session?.user?.id, tokens: userTokens, source: 'dashboard.rooms' }
  const CALENDAR_PATH = '/inventory/rooms/calendar'

  try {
    const [calendar, roomsInfo, avail] = await Promise.all([
      callBeds24(ctx, { method: 'GET', path: CALENDAR_PATH, query: calendarParams }),
      // Room base price, the fallback when the calendar has no overrides.
      // /inventory/rooms does not filter by roomId — fetch all and filter in code.
      callBeds24(ctx, { method: 'GET', path: '/inventory/rooms', query: { propertyId } }),
      // Beds24 ground-truth availability.
      callBeds24(ctx, {
        method: 'GET',
        path: '/inventory/rooms/availability',
        query: { roomId: roomId || undefined, propertyId, startDate: queryStartDate, endDate: queryEndDate },
      }),
    ])

    if (!calendar.ok) {
      return NextResponse.json(
        { error: 'Beds24 request failed', status: calendar.status, details: calendar.error },
        { status: calendar.creditExhausted ? 402 : 502 },
      )
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let data: any = calendar.data
    const availMap: Record<string, boolean> = avail.ok ? extractAvailabilityMap(avail.data, roomId) : {}

    // If the primary query came back empty for a specific room, retry without propertyId
    // (the room may belong to a different property than the user's default).
    const primaryEmpty = Array.isArray(data?.data) ? data.data.length === 0 : !data?.data
    if (primaryEmpty && roomId) {
      const fallback = await callBeds24(ctx, {
        method: 'GET',
        path: CALENDAR_PATH,
        query: { roomId, startDate: queryStartDate, endDate: queryEndDate, includePrices: '1', includeNumAvail: '1', includeOverrides: '1' },
      })
      if (fallback.ok) {
        const fallbackData = fallback.data as { data?: unknown } | undefined
        const fallbackHasData = Array.isArray(fallbackData?.data) ? fallbackData.data.length > 0 : !!fallbackData?.data
        if (fallbackHasData) data = fallbackData
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const roomsInfoData: any = roomsInfo.ok ? roomsInfo.data : null
    if (!roomsInfo.ok && process.env.NODE_ENV !== 'production') {
      console.log('[rooms GET] roomsInfo FAILED:', roomsInfo.status, roomsInfo.error.slice(0, 300))
    }

    if (process.env.NODE_ENV !== 'production') {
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

    // Blocked days stay even without a price, so the calendar can show them closed.
    let prices: PriceEntry[] = parseBeds24Calendar(data).flatMap((day): PriceEntry[] =>
      day.price === undefined && !isClosedDay(day)
        ? []
        : [{ date: day.date, price: day.price ?? 0, roomId: day.roomId, numAvail: effectiveNumAvail(day) }],
    )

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
      const filled: typeof prices = expandIsoDateRange(queryStartDate, queryEndDate).map((date) => ({
        date,
        price: basePrice,
        roomId,
        numAvail: availMap[date] !== false ? 1 : 0,
      }))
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

  // Prepare user-specific tokens if available (with DB fallback)
  const sessionTokens = session?.user?.beds24Token && session?.user?.beds24RefreshToken
    ? {
        accessToken: session.user.beds24Token,
        refreshToken: session.user.beds24RefreshToken,
      }
    : undefined
  const userTokens = sessionTokens ?? (session?.user?.id ? await resolveBeds24Tokens(session.user.id) : undefined)

  // The shared client refuses the write when the credit window is nearly used up,
  // marks the account suspended on credit exhaustion, and logs the write.
  const result = await callBeds24(
    { userId: session?.user?.id, tokens: userTokens, source: 'dashboard.rooms' },
    { method: 'POST', path: '/inventory/rooms/calendar', query: { propertyId }, body: normalizedPayload },
  )

  if (!result.ok) {
    if (result.refused) {
      return NextResponse.json({ error: result.error, retryAfterSeconds: result.credits?.resetsInSeconds ?? null }, { status: 429 })
    }
    if (result.status === 0) {
      return NextResponse.json({ error: 'Failed to reach Beds24', details: result.error }, { status: 502 })
    }
    return NextResponse.json(
      { error: `Beds24 דחתה את העדכון: ${result.error}`, status: result.status, details: result.body },
      { status: result.creditExhausted ? 402 : 502 },
    )
  }
  const data = result.data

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
  // Beds24 already holds the change; a failed cache write only delays the mirror
  // until the next webhook or sync, so it is reported, not treated as a failure.
  let cacheStale = false
  if (session?.user?.id) {
    const cacheWrite = await writeCacheAvailability(normalizedPayload, session.user.id, defaultRoomId, propertyId ?? undefined)
    if (!cacheWrite.ok) {
      cacheStale = true
      console.error('[rooms POST] availability_cache write failed:', cacheWrite.errors.join('; '))
    }
  }

  const headers = cacheStale ? { 'X-Hostly-Cache-Stale': '1' } : undefined
  if (process.env.NODE_ENV !== 'production') {
    return NextResponse.json({ data, debugPayload: normalizedPayload }, { headers })
  }
  return NextResponse.json(data, { headers })
}
