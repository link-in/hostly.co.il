import type { DashboardProvider, PriceRule, Reservation, RoomPrice } from '@/lib/dashboard/types'
import { buildChannelBookingUrl } from '@/lib/dashboard/channelLinks'

type Beds24ProviderConfig = {
  baseUrl?: string
  apiKey?: string
  /** Override the room ID used for fetching prices and bookings (multi-room support) */
  roomId?: string
}

const DEFAULT_BASE_URL = '/api/dashboard'

const buildHeaders = (apiKey?: string): Record<string, string> => {
  if (!apiKey) {
    return {}
  }

  return {
    Authorization: `Bearer ${apiKey}`,
  }
}

const fetchJson = async <T>(url: string, apiKey?: string): Promise<T> => {
  const response = await fetch(url, {
    headers: buildHeaders(apiKey),
  })

  if (!response.ok) {
    throw new Error(`Beds24 request failed: ${response.status} ${response.statusText}`)
  }

  return response.json() as Promise<T>
}

export const createBeds24Provider = (config: Beds24ProviderConfig = {}): DashboardProvider => {
  const baseUrl = config.baseUrl ?? DEFAULT_BASE_URL
  const apiKey = config.apiKey
  const roomId = config.roomId

  const buildRoomParam = (base: string) => {
    if (!roomId) return base
    const sep = base.includes('?') ? '&' : '?'
    return `${base}${sep}roomId=${encodeURIComponent(roomId)}`
  }

  return {
    getReservations: async () => {
      // Beds24 API V2 requires one `status` param per value — build URL via our API route
      // which in turn uses buildBookingsListUrl with proper URLSearchParams.append()
      const endpoint = buildRoomParam(
        `${baseUrl}/bookings?arrivalFrom=2024-01-01&includeInvoice=true`
      )
      const payload = await fetchJson<unknown>(endpoint, apiKey)
      const bookings = extractBookings(payload)
      const reservations = bookings.map(mapBookingToReservation)
      
      // Filter out cancelled reservations (status=0 in Beds24 = 'cancelled' after normalization)
      const activeReservations = reservations.filter(r => r.status !== 'cancelled')
      
      console.log(`📊 Fetched ${reservations.length} bookings, ${activeReservations.length} active (filtered ${reservations.length - activeReservations.length} cancelled)`)
      
      return activeReservations
    },
    getPricingRules: async () => {
      // Beds24 API does not expose a pricing rules endpoint in this flow.
      // Use the inventory calendar prices instead.
      return []
    },
    getRoomPrices: async () => {
      const endpoint = buildRoomParam(`${baseUrl}/rooms`)
      const payload = await fetchJson<unknown>(endpoint, apiKey)
      const prices = extractRoomPrices(payload)
      return prices
    },
  }
}

const extractBookings = (payload: unknown): Record<string, unknown>[] => {
  if (!payload) {
    return []
  }

  if (Array.isArray(payload)) {
    return payload as Record<string, unknown>[]
  }

  if (typeof payload === 'object') {
    const data = (payload as { data?: unknown }).data
    if (Array.isArray(data)) {
      return data as Record<string, unknown>[]
    }

    const bookings = (payload as { bookings?: unknown }).bookings
    if (Array.isArray(bookings)) {
      return bookings as Record<string, unknown>[]
    }
  }

  return []
}

const extractRoomPrices = (payload: unknown): RoomPrice[] => {
  if (!payload) {
    return []
  }

  if (typeof payload === 'object') {
    const prices = (payload as { prices?: unknown }).prices
    if (Array.isArray(prices)) {
      return prices as RoomPrice[]
    }
  }

  return []
}

export const mapBookingToReservation = (booking: Record<string, unknown>, index: number = 0): Reservation => {
  const firstName =
    (typeof booking.firstName === 'string' && booking.firstName) ||
    (typeof booking.guestFirstName === 'string' && booking.guestFirstName) ||
    ''
  const lastName =
    (typeof booking.lastName === 'string' && booking.lastName) ||
    (typeof booking.guestLastName === 'string' && booking.guestLastName) ||
    ''
  const guestName =
    `${firstName} ${lastName}`.trim() ||
    (typeof booking.guestName === 'string' && booking.guestName) ||
    (typeof booking.name === 'string' && booking.name) ||
    'אורח'

  const checkIn =
    (typeof booking.arrival === 'string' && booking.arrival) ||
    (typeof booking.checkIn === 'string' && booking.checkIn) ||
    (typeof booking.startDate === 'string' && booking.startDate) ||
    ''

  const checkOut =
    (typeof booking.departure === 'string' && booking.departure) ||
    (typeof booking.checkOut === 'string' && booking.checkOut) ||
    (typeof booking.endDate === 'string' && booking.endDate) ||
    ''

  const nights =
    Number(booking.numNights ?? booking.nights ?? booking.nightCount ?? 0) ||
    calculateNights(checkIn, checkOut)

  const totalFromFields =
    Number(booking.price ?? booking.totalPrice ?? booking.total ?? booking.grandTotal ?? booking.invoiceTotal ?? 0) || 0
  const total = totalFromFields || extractInvoiceTotal(booking)

  // Handle both numeric and string status values from Beds24
  // Numeric: 0=Cancelled, 1=Confirmed, 2=New, 3=Request, 4=Black, 5=Inquiry
  // TypeScript fix: validate status type before passing to normalizeStatus
  const rawStatus = booking.status ?? booking.bookingStatus
  const validStatus = (typeof rawStatus === 'string' || typeof rawStatus === 'number') ? rawStatus : undefined
  const status = normalizeStatus(validStatus)

  const source =
    (typeof booking.channel === 'string' && booking.channel) ||
    (typeof booking.apiSource === 'string' && booking.apiSource) ||
    (typeof booking.referer === 'string' && booking.referer) ||
    undefined

  const apiReference = (() => {
    const raw = booking.apiReference ?? booking.reference ?? booking.voucher
    if (raw === undefined || raw === null) return undefined
    const str = String(raw).trim()
    return str.length > 0 ? str : undefined
  })()

  const cleaningCost = (() => {
    if (booking.hasCleaning === false) {
      return undefined
    }
    if (typeof booking.cleaningCost === 'number' && Number.isFinite(booking.cleaningCost)) {
      return booking.cleaningCost > 0 ? booking.cleaningCost : undefined
    }
    if (typeof booking.cleaningCost === 'string' && !isNaN(Number(booking.cleaningCost))) {
      const val = Number(booking.cleaningCost)
      return val > 0 ? val : undefined
    }
    if (typeof booking.cleanerCost === 'number' && Number.isFinite(booking.cleanerCost)) {
      return booking.cleanerCost > 0 ? booking.cleanerCost : undefined
    }
    const invoice = booking.invoice
    const invoiceItems = Array.isArray(invoice)
      ? invoice
      : (invoice && typeof invoice === 'object' && Array.isArray((invoice as { items?: unknown }).items)
          ? (invoice as { items: unknown[] }).items
          : [])
    for (const item of invoiceItems) {
      if (item && typeof item === 'object') {
        const desc = String((item as Record<string, unknown>).description || '').toLowerCase()
        if (desc.includes('ניקיון') || desc.includes('clean') || desc.includes('מנקה')) {
          const amt = Number((item as Record<string, unknown>).amount ?? (item as Record<string, unknown>).total)
          if (!isNaN(amt) && amt > 0) return amt
        }
      }
    }
    const notesStr = String(booking.notes || '')
    const match = notesStr.match(/\[?(?:עלות\s*ניקיון|עלות\s*מנקה|ניקיון|cleanerCost|cleaningCost)[:=]?\s*₪?\s*(\d+)\]?/i)
    if (match && match[1]) {
      const val = Number(match[1])
      if (!isNaN(val) && val > 0) return val
    }
    return undefined
  })()

  const cleanerName = (() => {
    if (booking.hasCleaning === false || cleaningCost === undefined) {
      return undefined
    }
    if (typeof booking.cleanerName === 'string' && booking.cleanerName.trim()) {
      return booking.cleanerName.trim()
    }
    const notesStr = String(booking.notes || '')
    const match = notesStr.match(/\[?(?:שם\s*מנקה|מנקה)[:=]?\s*([^\]\n,]+)\]?/i)
    if (match && match[1]) {
      return match[1].trim()
    }
    return undefined
  })()

  const hasCleaning = typeof booking.hasCleaning === 'boolean'
    ? booking.hasCleaning
    : (cleaningCost !== undefined && cleaningCost > 0 ? true : undefined)

  return {
    id: String(booking.id ?? booking.bookingId ?? booking.reservationId ?? `booking_${index}`),
    guestName,
    checkIn,
    checkOut,
    nights,
    total,
    status,
    source,
    apiReference,
    channelUrl: buildChannelBookingUrl(source, apiReference) ?? undefined,
    unitName:
      (typeof booking.roomName === 'string' && booking.roomName) ||
      (typeof booking.unitName === 'string' && booking.unitName) ||
      (typeof booking.propertyName === 'string' && booking.propertyName) ||
      undefined,
    roomId:
      (typeof booking.roomId === 'string' && booking.roomId) ||
      (typeof booking.roomId === 'number' && String(booking.roomId)) ||
      undefined,
    propertyId:
      (typeof booking.propertyId === 'string' && booking.propertyId) ||
      (typeof booking.propertyId === 'number' && String(booking.propertyId)) ||
      undefined,
    createdAt: typeof booking.bookingTime === 'string' ? booking.bookingTime : undefined,
    phone: (() => {
      const val = booking.phone ?? booking.mobile ?? booking.guestPhone ?? booking.guestMobile
      if (val === undefined || val === null) return undefined
      const str = String(val).trim()
      return str.length > 0 ? str : undefined
    })(),
    email: (() => {
      const val = booking.email ?? booking.guestEmail
      if (val === undefined || val === null) return undefined
      const str = String(val).trim()
      return str.length > 0 ? str : undefined
    })(),
    adults: (() => {
      const numAdults = Number(booking.numAdult ?? booking.numAdults ?? booking.adults ?? 0) || 0
      return numAdults > 0 ? numAdults : undefined
    })(),
    children: (() => {
      const numChildren = Number(booking.numChild ?? booking.numChildren ?? booking.children ?? 0) || 0
      return numChildren > 0 ? numChildren : undefined
    })(),
    guests: (() => {
      const numAdults = Number(booking.numAdult ?? booking.numAdults ?? booking.adults ?? 0) || 0
      const numChildren = Number(booking.numChild ?? booking.numChildren ?? booking.children ?? 0) || 0
      const numGuests = Number(booking.numGuest ?? booking.numGuests ?? booking.guests ?? 0) || 0
      
      // If we have a total guest count, use it
      if (numGuests > 0) return numGuests
      
      // Otherwise, sum adults and children
      const total = numAdults + numChildren
      return total > 0 ? total : undefined
    })(),
    notes:
      (typeof booking.notes === 'string' && booking.notes) ||
      (typeof booking.infoItems === 'string' && booking.infoItems) ||
      undefined,
    hasCleaning,
    cleaningCost,
    cleanerName,
  }
}

export const normalizeBeds24BookingStatus = (
  value: string | number | undefined,
): Reservation['status'] => {
  // Beds24: 0=Cancelled, 1=Confirmed, 2=New, 3=Request, 4=Black, 5=Inquiry
  // "New" is a real accepted booking (same as webhook isConfirmedBookingStatus), not a request.
  const fromNumeric = (n: number): Reservation['status'] | null => {
    if (n === 0) return 'cancelled'
    if (n === 1 || n === 2) return 'confirmed'
    if (n === 3) return 'request'
    if (n === 4) return 'cancelled' // Black (blocked dates)
    if (n === 5) return 'inquiry' // Airbnb request-to-book / inquiry — show on calendar, does not occupy
    return null
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return fromNumeric(value) ?? 'pending'
  }

  if (!value) return 'pending'
  const normalized = String(value).trim().toLowerCase()

  // Beds24 often returns status as a digit string ("1", "2", …)
  if (/^\d+$/.test(normalized)) {
    return fromNumeric(Number(normalized)) ?? 'pending'
  }

  if (normalized.includes('inquiry')) {
    return 'inquiry'
  }
  if (normalized.includes('request')) {
    return 'request'
  }
  if (normalized.includes('cancel')) {
    return 'cancelled'
  }
  // "new" / "confirmed" / "booked" are real bookings on the calendar
  if (
    normalized.includes('new') ||
    normalized.includes('confirm') ||
    normalized.includes('booked')
  ) {
    return 'confirmed'
  }
  return 'pending'
}

/** @deprecated Use normalizeBeds24BookingStatus — kept as alias for local call sites. */
const normalizeStatus = normalizeBeds24BookingStatus

const calculateNights = (checkIn: string, checkOut: string) => {
  const start = new Date(checkIn)
  const end = new Date(checkOut)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return 0
  }
  const diffMs = end.getTime() - start.getTime()
  return diffMs > 0 ? Math.ceil(diffMs / (1000 * 60 * 60 * 24)) : 0
}

const extractInvoiceTotal = (booking: Record<string, unknown>) => {
  const invoice = booking.invoice
  const invoiceItems = Array.isArray(invoice)
    ? invoice
    : (invoice && typeof invoice === 'object' && Array.isArray((invoice as { items?: unknown }).items)
        ? (invoice as { items: unknown[] }).items
        : [])

  if (!invoiceItems.length) {
    return 0
  }

  const sum = invoiceItems.reduce((total, item) => {
    if (!item || typeof item !== 'object') {
      return total
    }
    const amount =
      (typeof (item as { amount?: unknown }).amount === 'number' && (item as { amount: number }).amount) ||
      (typeof (item as { amount?: unknown }).amount === 'string' && Number.parseFloat((item as { amount: string }).amount)) ||
      (typeof (item as { total?: unknown }).total === 'number' && (item as { total: number }).total) ||
      (typeof (item as { total?: unknown }).total === 'string' && Number.parseFloat((item as { total: string }).total)) ||
      0
    return Number.isFinite(amount) ? total + amount : total
  }, 0)

  return Number.isFinite(sum) ? sum : 0
}
