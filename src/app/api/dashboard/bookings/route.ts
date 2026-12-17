import { NextResponse } from 'next/server'
import { requireDashboardUser, resolveRoomId } from '@/lib/auth/dashboardAccess'
import { fetchWithTokenRefresh } from '@/lib/beds24/tokenManager'
import { sendWhatsAppMessage } from '@/lib/whatsapp'
import { createServerClient } from '@/lib/supabase/server'
import { getUserByEmail } from '@/lib/auth/getUsersDb'
import { normalizePhoneNumber } from '@/lib/utils/phoneFormatter'
import { addOrUpdateCustomer } from '@/lib/customers/addOrUpdateCustomer'
import { normalizeBookingItem, extractBookingId, extractUserTokens } from '@/lib/bookings/normalizer'
import { updateNotesWithCleaning } from '@/lib/bookings/cleaningNotes'
import { buildBookingsListUrl } from '@/lib/beds24/bookingsQuery'
import { notifyOwnersOfBookingCancellation } from '@/lib/notifications/bookingAlerts'
import { buildOwnerPhoneList } from '@/lib/notifications/ownerPhones'
import { sendOwnerCopyOfGuestMessage } from '@/lib/notifications/ownerCopy'
import { refreshRoomCache } from '@/lib/availability/cache'
import { loadOwnedBooking } from '@/lib/bookings/bookingOwnership'
import { parseCancelBookingBody, parseCreateBookingBody, parseUpdateBookingBody } from '@/lib/bookings/bookingSchemas'
import { detectAndMarkCreditError } from '@/lib/beds24/creditGuard'

export const dynamic = 'force-dynamic'  // Allow POST requests for creating bookings
export const revalidate = 0

const DEFAULT_BASE_URL = 'https://api.beds24.com/v2'

const getBaseUrl = () => process.env.BEDS24_API_BASE_URL ?? DEFAULT_BASE_URL

export async function GET(request: Request) {
  // The session identifies which property/room to fetch — no session, no data
  const access = await requireDashboardUser()
  if (!access.ok) return access.response
  const { session, scope } = access

  const propertyId = scope.propertyId
  // Allow client to override roomId via query param (multi-room support) — only for the user's own rooms
  const requestUrl = new URL(request.url)
  const room = resolveRoomId(scope, requestUrl.searchParams.get('roomId'))
  if (!room.ok) return room.response
  const roomId = room.roomId ?? null

  if (!propertyId) {
    return NextResponse.json(
      { error: 'Missing propertyId — complete onboarding to set up your property.' },
      { status: 400 }
    )
  }

  const url = buildBookingsListUrl(getBaseUrl(), {
    propertyId,
    roomId,
    extraQuery: process.env.BEDS24_BOOKINGS_QUERY,
  })

  console.log(`🔍 Fetching bookings for Property: ${propertyId}${roomId ? `, Room: ${roomId}` : ' (no roomId)'}`)

  // Prepare user-specific tokens if available
  const userTokens = session?.user?.beds24Token && session?.user?.beds24RefreshToken
    ? {
        accessToken: session.user.beds24Token,
        refreshToken: session.user.beds24RefreshToken,
      }
    : undefined

  if (userTokens) {
    console.log('🔑 Using user-specific Beds24 tokens')
  } else {
    console.log('🌍 Using global Beds24 tokens')
  }

  try {
    const response = await fetchWithTokenRefresh(url.toString(), {}, userTokens, session?.user?.id)

    if (!response.ok) {
      const details = await response.text()
      console.error(`❌ Beds24 GET /bookings failed: HTTP ${response.status} ${response.statusText}`, {
        url: url.toString(),
        details,
        propertyId,
        roomId,
        usingUserTokens: !!userTokens,
      })
      return NextResponse.json(
          { error: 'Beds24 request failed', status: response.status, details },
        { status: 502 }
      )
    }

    const data = await response.json()
    console.log(`✅ Fetched ${Array.isArray(data) ? data.length : 'unknown'} bookings`)
    return NextResponse.json(data)
  } catch (error) {
    console.error(`❌ Beds24 GET /bookings threw an exception:`, {
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      url: url.toString(),
      usingUserTokens: !!userTokens,
    })
    return NextResponse.json(
      {
        error: 'Failed to reach Beds24',
        details: error instanceof Error ? error.message : String(error),
        endpoint: url.toString(),
      },
      { status: 502 }
    )
  }
}

export async function POST(request: Request) {
  const access = await requireDashboardUser()
  if (!access.ok) return access.response
  const { session, scope } = access

  let requestBody: unknown
  try {
    requestBody = await request.json()
  } catch (error) {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
  }

  // { bookings: [...], sendWhatsApp?, roomId? } or the old format (one booking or an array)
  const parsed = parseCreateBookingBody(requestBody)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { bookings, sendWhatsApp, roomId: requestedRoomId } = parsed.value

  // 🎭 Demo Mode Protection: Block real actions for demo users
  if (session?.user?.isDemo) {
    console.log('🎭 Demo user attempted to create booking - returning fake success')
    return NextResponse.json({
      success: true,
      message: 'Demo Mode: הזמנה נוצרה בהצלחה (סימולציה בלבד)',
      demo: true,
      booking: {
        id: `demo_${Date.now()}`,
        status: 'confirmed',
        message: 'במצב דמו, הזמנות לא נשמרות בפועל ולא נשלחות הודעות WhatsApp'
      }
    })
  }
  
  const propertyId = scope.propertyId
  // Use roomId from request (active tab) if provided — it must be one of the user's rooms —
  // otherwise fall back to the user's first room
  const room = resolveRoomId(scope, requestedRoomId)
  if (!room.ok) return room.response
  const roomId = room.roomId

  if (!propertyId || !roomId) {
    return NextResponse.json({ error: 'Missing BEDS24_PROPERTY_ID or BEDS24_ROOM_ID' }, { status: 500 })
  }

  const normalizedPayload = bookings.map((item) => normalizeBookingItem(item, propertyId, roomId))

  console.log('Beds24 booking payload', normalizedPayload)

  const userTokens = extractUserTokens(session)

  const response = await fetchWithTokenRefresh(`${getBaseUrl()}/bookings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(normalizedPayload),
  }, userTokens, session?.user?.id)

  if (!response.ok) {
    // Detect credit exhaustion and persist suspension flag for the dashboard
    await detectAndMarkCreditError(response, session?.user?.id)
    const details = await response.text()
    return NextResponse.json(
      { error: 'Beds24 request failed', status: response.status, details },
      { status: response.status === 402 ? 402 : 502 }
    )
  }

  const data = await response.json()
  
  console.log('✅ Beds24 response:', JSON.stringify(data, null, 2))

  // Beds24 doesn't send webhooks for API-created bookings — always persist
  // customer + check-in here. WhatsApp stays optional via sendWhatsApp.
  const firstBooking = normalizedPayload[0]
  const guestName = `${String(firstBooking.firstName || '')} ${String(firstBooking.lastName || '')}`.trim()
  const guestPhoneRaw = String(firstBooking.mobile || firstBooking.phone || '')
  const guestPhone = guestPhoneRaw ? normalizePhoneNumber(guestPhoneRaw) : ''
  const guestEmail = String(firstBooking.email || '')
  const checkInDate = String(firstBooking.arrival || '')
  const checkOutDate = String(firstBooking.departure || '')
  const numAdult = Number(firstBooking.numAdult) || 1
  const bookingId = extractBookingId(data)

  console.log(`👤 Guest: ${guestName}, Phone: ${guestPhoneRaw} → ${guestPhone}, Booking: ${bookingId}`)

  let checkInLink = ''

  if (session?.user?.id && guestName) {
    try {
      console.log('👥 Saving customer to database...')
      const customerResult = await addOrUpdateCustomer({
        userId: session.user.id,
        fullName: guestName,
        phone: guestPhone || null,
        email: guestEmail || null,
        bookingDate: checkInDate || new Date().toISOString(),
        bookingSource: 'direct',
      })
      if (customerResult.success) {
        console.log('✅ Customer saved/updated:', customerResult.customerId)
      } else {
        console.error('❌ Failed to save customer:', customerResult.error)
      }
    } catch (customerError) {
      console.error('❌ Error saving customer:', customerError)
    }

    try {
      console.log('🔐 Creating check-in record...')
      const requestUrl = new URL(request.url)
      const baseUrl = process.env.NEXTAUTH_URL || `${requestUrl.protocol}//${requestUrl.host}`
      const checkInRes = await fetch(`${baseUrl}/api/check-in/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId,
          guestName,
          guestPhone,
          guestEmail: guestEmail || null,
          checkInDate,
          checkOutDate,
          numAdult,
          numChild: Number(firstBooking.numChild) || 0,
          userId: session.user.id,
        }),
      })
      if (checkInRes.ok) {
        const checkInData = await checkInRes.json()
        checkInLink = checkInData.link
        console.log('✅ Check-in created:', checkInLink)
      } else {
        console.error('❌ Failed to create check-in record')
      }
    } catch (checkInError) {
      console.error('❌ Error creating check-in:', checkInError)
    }
  } else {
    console.warn('⚠️ Skipping customer/check-in — missing session user or guest name')
  }

  if (!sendWhatsApp) {
    console.log('⏭️ Skipping WhatsApp - disabled by user')
    if (process.env.NODE_ENV !== 'production') {
      return NextResponse.json({ data, debugPayload: normalizedPayload })
    }
    return NextResponse.json(data)
  }

  try {
    console.log('📝 Starting WhatsApp/notifications process...')

    // Save to Supabase notifications_log
    console.log('💾 Attempting to save to Supabase...')
    const supabase = createServerClient()
    const { data: logData, error: logError } = await supabase
      .from('notifications_log')
      .insert({
        guest_name: guestName,
        phone: guestPhone,
        guest_email: guestEmail || null,
        check_in_date: checkInDate,
        booking_id: bookingId !== 'N/A' ? String(bookingId) : null,
        raw_payload: {
          source: 'dashboard',
          booking: firstBooking,
          beds24Response: data,
        },
        status: 'received',
        created_at: new Date().toISOString(),
      })
      .select()

    if (logError) {
      console.log('❌ SUPABASE ERROR:', JSON.stringify(logError, null, 2))
      console.error('❌ Failed to save to notifications_log:', logError)
    } else {
      console.log('✅ Saved to Supabase! Record ID:', logData?.[0]?.id)
    }

    const recordId = logData?.[0]?.id

    // Get owner info for room name and phone
    const ownerEmail = session?.user?.email
    console.log(`👤 Owner email: ${ownerEmail}`)
    let ownerInfo = { phoneNumber: null as string | null, phoneNumbers: [] as string[], roomName: null as string | null }

    if (ownerEmail) {
      try {
        const user = await getUserByEmail(ownerEmail)
        if (user) {
          ownerInfo = {
            phoneNumber: user.phoneNumber || null,
            phoneNumbers: buildOwnerPhoneList(user.phoneNumber, user.secondaryPhoneNumber),
            roomName: user.displayName || null,
          }
          console.log(`📞 Owner info: phone=${ownerInfo.phoneNumber}, name=${ownerInfo.roomName}`)
        } else {
          console.log('⚠️  Owner user not found')
        }
      } catch (error) {
        console.log('❌ ERROR getting owner info:', error)
        console.error('❌ Error getting owner info:', error)
      }
    } else {
      console.log('⚠️  No owner email in session')
    }

    // Send WhatsApp to guest
    let whatsappResult: { success: boolean; provider: string; error?: string } = {
      success: false,
      provider: 'none',
      error: 'No phone number',
    }

    let guestMessage = ''
    let guestMessageBookingId: string | number | null = null

    if (guestPhone) {
      const propertyName = ownerInfo.roomName || 'Mountain View'

      let message = `שלום ${guestName}! 🏔️\n\nקיבלנו את הזמנתך ב-${propertyName}.\n📅 תאריך כניסה: ${checkInDate}\n📅 תאריך יציאה: ${checkOutDate}\n\n`

      message += `נשמח לארח אותך! 🎉`
      guestMessage = message

      const metaBookingId =
        typeof firstBooking.id === 'string' || typeof firstBooking.id === 'number'
          ? firstBooking.id
          : bookingId !== 'N/A'
            ? bookingId
            : (recordId ?? null)
      guestMessageBookingId = metaBookingId

      whatsappResult = await sendWhatsAppMessage(
        {
          to: guestPhone,
          message,
        },
        {
          userId: session?.user?.id,
          bookingId: metaBookingId,
          messageType: 'manual_booking_guest',
          recipientRole: 'guest',
          recipientName: guestName,
        },
      )

      console.log(`📱 Guest WhatsApp (${guestPhone}):`, whatsappResult.success ? '✅ Sent' : `❌ Failed - ${whatsappResult.error}`)
    } else {
      console.warn('⚠️  Skipping guest WhatsApp - no phone number')
    }

    // העתק זהה של הודעת האורח לבעל הנכס — ביטחון שההזמנה נקלטה ושהאורח אכן קיבל הודעה.
    // נשלח רק אחרי שהודעת האורח נשלחה בהצלחה, כדי שההעתק לא יטעה את הבעלים.
    if (whatsappResult.success && guestMessage) {
      const copyResults = await sendOwnerCopyOfGuestMessage({
        ownerPhones: ownerInfo.phoneNumbers,
        guestPhone,
        message: guestMessage,
        userId: session?.user?.id,
        bookingId: guestMessageBookingId,
        guestName,
      })
      for (const result of copyResults) {
        console.log(`📋 Owner copy (${result.to}):`, result.success ? '✅ Sent' : `❌ Failed - ${result.error}`)
      }
    }

    // Update database with WhatsApp status
    if (recordId) {
      const status = whatsappResult.success ? 'sent' : 'failed'
      await supabase
        .from('notifications_log')
        .update({
          status,
          whatsapp_sent_at: whatsappResult.success ? new Date().toISOString() : null,
          whatsapp_error: whatsappResult.error || null,
        })
        .eq('id', recordId)
    }

  } catch (whatsappError) {
    // Don't fail the booking creation if WhatsApp fails
    console.log('❌ CAUGHT ERROR in WhatsApp/Supabase block:', whatsappError)
    console.error('❌ Error sending WhatsApp:', whatsappError)
  }

  console.log('🏁 Finished booking creation process')

  if (process.env.NODE_ENV !== 'production') {
    return NextResponse.json({ data, debugPayload: normalizedPayload })
  }
  return NextResponse.json(data)
}

// PATCH endpoint for updating existing bookings (Direct bookings only)
export async function PATCH(request: Request) {
  const access = await requireDashboardUser()
  if (!access.ok) return access.response
  const { session, scope } = access

  let requestBody: unknown
  try {
    requestBody = await request.json()
  } catch (error) {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
  }

  if (!requestBody || typeof requestBody !== 'object' || !('bookingId' in requestBody)) {
    return NextResponse.json({ error: 'Missing bookingId in request' }, { status: 400 })
  }

  // 🎭 Demo Mode Protection (demo bookings have mock ids like `res_1002`, so this comes before validation)
  if (session?.user?.isDemo) {
    console.log('🎭 Demo user attempted to update booking - returning fake success')
    return NextResponse.json({
      success: true,
      message: 'Demo Mode: הזמנה עודכנה בהצלחה (סימולציה בלבד)',
      demo: true,
    })
  }

  const parsed = parseUpdateBookingBody(requestBody)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  
  const propertyId = scope.propertyId

  if (!propertyId || scope.roomIds.length === 0) {
    return NextResponse.json({ error: 'Missing BEDS24_PROPERTY_ID or BEDS24_ROOM_ID' }, { status: 500 })
  }

  // The property always comes from the account; a client-sent propertyId is ignored
  const { bookingId, propertyId: _clientPropertyId, isChannelBooking: _isChannelBooking, ...updates } = parsed.value

  // A room sent by the client (moving the booking) must be one of the user's rooms
  const hasRequestedRoom = updates.roomId !== undefined && updates.roomId !== null && String(updates.roomId).trim() !== ''
  const requestedRoom = resolveRoomId(scope, updates.roomId)
  if (!requestedRoom.ok) return requestedRoom.response

  const userTokens = extractUserTokens(session)

  // The booking itself must belong to the user — the id comes from the client
  const owned = await loadOwnedBooking({ baseUrl: getBaseUrl(), scope, bookingId, userTokens, userId: session.user.id })
  if (!owned.ok) return owned.response

  // Build update payload for Beds24 V2 API
  // IMPORTANT: Per official Beds24 documentation:
  // - Use POST (not PATCH) to /bookings
  // - Include 'id' field (not 'bookId') in the payload
  // - Send as array: [{id: xxx, ...fields to update}]
  // - Only include fields that need updating
  const booking: Record<string, unknown> = {
    id: bookingId, // CRITICAL: use 'id' field for updates
    propertyId, // Include required fields
    roomId: hasRequestedRoom ? requestedRoom.roomId : owned.booking.roomId,
  }

  // Add only fields that are actually being updated
  if (updates.arrival) booking.arrival = updates.arrival
  if (updates.departure) booking.departure = updates.departure
  if (updates.firstName) booking.firstName = updates.firstName
  if (updates.lastName) booking.lastName = updates.lastName
  
  // Normalize phone numbers before sending to Beds24
  if (updates.mobile) {
    const normalizedMobile = normalizePhoneNumber(String(updates.mobile))
    booking.mobile = normalizedMobile
    console.log('📱 Normalized mobile:', updates.mobile, '->', normalizedMobile)
  }
  if (updates.phone) {
    const normalizedPhone = normalizePhoneNumber(String(updates.phone))
    booking.phone = normalizedPhone
    console.log('📱 Normalized phone:', updates.phone, '->', normalizedPhone)
  }
  
  if (updates.email) booking.email = updates.email
  if (updates.numAdult !== undefined) booking.numAdult = updates.numAdult
  if (updates.numChild !== undefined) booking.numChild = updates.numChild
  if (updates.notes !== undefined) {
    booking.notes = updates.notes || '' // Send notes even if empty
    console.log('📝 Notes update:', updates.notes || '(empty)')
  }
  if (updates.status) booking.status = updates.status

  if (updates.cleaningCost !== undefined || updates.hasCleaning !== undefined) {
    const cost = Number(updates.cleaningCost) || 0
    const hasCleaning = updates.hasCleaning !== undefined ? Boolean(updates.hasCleaning) : cost > 0
    booking.cleaningCost = cost
    booking.hasCleaning = hasCleaning
    if (updates.cleanerName !== undefined) {
      booking.cleanerName = updates.cleanerName ? String(updates.cleanerName).trim() : ''
    }
    const currentNotes = typeof booking.notes === 'string'
      ? booking.notes
      : (typeof updates.notes === 'string' ? updates.notes : '')
    booking.notes = updateNotesWithCleaning(
      currentNotes,
      cost,
      updates.cleanerName ? String(updates.cleanerName).trim() : undefined,
      hasCleaning
    )
  }
  
  // Handle price update - send as direct field (not invoice)
  // Note: For updates, Beds24 accepts direct 'price' field
  if (updates.price !== undefined) {
    const priceValue = Number(updates.price)
    if (isNaN(priceValue) || priceValue < 0) {
      console.error('❌ Invalid price value:', updates.price)
      return NextResponse.json({ error: 'Invalid price value' }, { status: 400 })
    }
    booking.price = priceValue
    console.log('💰 Price update:', priceValue)
  }

  console.log('📝 Updating booking in Beds24:', bookingId)
  console.log('📦 Update payload:', JSON.stringify(booking, null, 2))

  try {
    // CORRECT METHOD per Beds24 V2 documentation:
    // POST to /bookings with array containing object with 'id' field
    // Example: [{ "id": 7777777, "departure": "2021-01-10" }]
    const updateUrl = `${getBaseUrl()}/bookings`
    console.log('🔗 POST URL:', updateUrl)
    console.log('🔑 Booking ID (in payload):', bookingId)
    
    // Send as array with booking object containing 'id' field
    const response = await fetchWithTokenRefresh(updateUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify([booking]), // Array format per documentation
    }, userTokens, session?.user?.id) // Pass userId for token persistence

    if (!response.ok) {
      const details = await response.text()
      console.error('❌ Beds24 API HTTP Error:', {
        status: response.status,
        statusText: response.statusText,
        details,
        url: updateUrl,
        bookingId,
        userId: session?.user?.id,
        usingUserTokens: !!userTokens,
        payload: booking,
      })
      
      // Provide more helpful error messages
      let errorMessage = 'Beds24 update failed'
      if (response.status === 401) {
        errorMessage = 'Authentication failed - token may be expired or invalid'
      } else if (response.status === 403) {
        errorMessage = 'Access denied - check token permissions'
      } else if (response.status === 404) {
        errorMessage = 'Booking not found - verify booking ID'
      } else if (response.status === 502) {
        errorMessage = 'Beds24 service error - please try again'
      }
      
      return NextResponse.json(
        { 
          error: errorMessage, 
          status: response.status, 
          details,
          bookingId,
        },
        { status: 502 }
      )
    }

    const data = await response.json()
    
    console.log('✅ Beds24 update response:', JSON.stringify(data, null, 2))
    
    // Check for errors in Beds24 JSON API response
    // Response format: { "bookings": [...], "errors": [...] } or array of results
    let hasError = false
    let errorMessage = ''
    let errorDetails: any[] = []
    
    if (data.errors && Array.isArray(data.errors) && data.errors.length > 0) {
      // Global errors
      hasError = true
      errorDetails = data.errors
      errorMessage = data.errors.map((e: any) => e.message || JSON.stringify(e)).join(', ')
    } else if (data.bookings && Array.isArray(data.bookings)) {
      // Check each booking result
      const failedBooking = data.bookings.find((b: any) => b.success === false || b.errors)
      if (failedBooking) {
        hasError = true
        const errors = failedBooking.errors || []
        errorDetails = errors
        errorMessage = errors.map((e: any) => `${e.field || 'unknown'}: ${e.message || 'error'}`).join(', ') || 'Update failed'
      }
    } else if (Array.isArray(data) && data.length > 0) {
      // Legacy format check
      const firstResult = data[0]
      if (firstResult.success === false) {
        hasError = true
        const errors = firstResult.errors || []
        errorDetails = errors
        errorMessage = errors.map((e: any) => `${e.field || 'unknown'}: ${e.message || 'error'}`).join(', ') || 'Unknown error'
      }
    }
    
    if (hasError) {
      console.error('❌ Beds24 returned validation error:', {
        errorMessage,
        errorDetails,
        bookingId,
        payload: booking,
      })
      return NextResponse.json(
        { 
          error: 'Booking update validation failed', 
          message: errorMessage,
          details: errorDetails,
          beds24Response: data,
          bookingId,
        },
        { status: 400 }
      )
    }
    
    console.log('✅ Booking updated successfully:', bookingId)
    return NextResponse.json({ success: true, data, bookingId })
  } catch (error) {
    console.error('❌ Unexpected error updating booking:', {
      error,
      errorMessage: error instanceof Error ? error.message : String(error),
      errorStack: error instanceof Error ? error.stack : undefined,
      bookingId,
      userId: session?.user?.id,
      usingUserTokens: !!userTokens,
    })
    return NextResponse.json(
      { 
        error: 'Failed to update booking', 
        message: error instanceof Error ? error.message : 'Unknown error occurred',
        details: error instanceof Error ? error.message : String(error),
        bookingId,
      },
      { status: 500 }
    )
  }
}

/**
 * DELETE endpoint - Cancel a booking in Beds24 (sets status to cancelled)
 * Allows cancelling Direct bookings as well as channel bookings (when cancelled on OTA and out of sync)
 * 
 * Note: We use POST with status='cancelled' instead of HTTP DELETE because:
 * - The global token may not have delete:bookings scope
 * - Cancelling preserves booking history in Beds24
 * - Works reliably with write:bookings scope
 */
export async function DELETE(request: Request) {
  const access = await requireDashboardUser()
  if (!access.ok) return access.response
  const { session, scope } = access


  // 🎭 Demo Mode Protection
  if (session?.user?.isDemo) {
    console.log('🎭 Demo user attempted to cancel booking - returning fake success')
    return NextResponse.json({
      success: true,
      message: 'Demo Mode: הזמנה בוטלה בהצלחה (סימולציה בלבד)',
      demo: true,
    })
  }

  let requestBody: unknown
  try {
    requestBody = await request.json()
  } catch (error) {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
  }

  if (!requestBody || typeof requestBody !== 'object' || !('bookingId' in requestBody)) {
    return NextResponse.json({ error: 'Missing bookingId in request' }, { status: 400 })
  }

  const parsed = parseCancelBookingBody(requestBody)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { bookingId, source, arrival, departure, guestName, guestPhone } = parsed.value

  // Log booking source for audit
  console.log(`🗑️ Cancelling booking: ${bookingId} (source: ${source || 'unknown'})`)

  if (!scope.propertyId || scope.roomIds.length === 0) {
    return NextResponse.json(
      { error: 'Missing required fields: propertyId and roomId' },
      { status: 400 }
    )
  }

  // A room sent by the client must be one of the user's rooms
  const requestedRoom = resolveRoomId(scope, parsed.value.roomId)
  if (!requestedRoom.ok) return requestedRoom.response

  const userTokens = extractUserTokens(session)

  // The booking itself must belong to the user; its property and room come from Beds24, not the client
  const owned = await loadOwnedBooking({ baseUrl: getBaseUrl(), scope, bookingId, userTokens, userId: session.user.id })
  if (!owned.ok) return owned.response
  const { propertyId, roomId } = owned.booking

  try {
    // Cancel the booking using POST method (same as update)
    // POST /bookings with array containing booking with status=0
    const bookingIdInt = parseInt(bookingId, 10)
    const propertyIdInt = parseInt(propertyId, 10)
    const roomIdInt = parseInt(roomId, 10)
    
    const cancelUrl = `${getBaseUrl()}/bookings`
    
    // Payload for cancellation - array format like update
    // Important: status must be a STRING not a number per API docs!
    const payload = [{
      id: bookingIdInt,
      propertyId: propertyIdInt,
      roomId: roomIdInt,
      status: 'cancelled',  // String value as per API docs
    }]
    
    console.log('🗑️ Cancelling Direct booking:', bookingId)
    console.log('🔗 POST URL:', cancelUrl)
    console.log('📤 Payload:', JSON.stringify(payload, null, 2))
    
    const response = await fetchWithTokenRefresh(cancelUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }, userTokens, session?.user?.id)
    
    console.log('📥 Response status:', response.status, response.statusText)

    if (!response.ok) {
      const details = await response.text()
      console.error('❌ Beds24 API Error:', {
        status: response.status,
        statusText: response.statusText,
        details,
        bookingId,
      })
      
      let errorMessage = 'Beds24 cancellation failed'
      if (response.status === 404) {
        errorMessage = 'Booking not found - may have been already cancelled'
      } else if (response.status === 403) {
        errorMessage = 'Access denied - check API token permissions'
      }
      
      return NextResponse.json(
        { error: errorMessage, status: response.status, details, bookingId },
        { status: 502 }
      )
    }

    const data = await response.json()
    console.log('📦 Beds24 cancel response:', JSON.stringify(data, null, 2))

    const sendCancelWhatsApp = () =>
      notifyOwnersOfBookingCancellation({
        bookingId: bookingIdInt,
        propertyId: propertyIdInt,
        roomId: roomIdInt,
        guestName: typeof guestName === 'string' && guestName.trim() ? guestName.trim() : 'אורח',
        guestPhone: typeof guestPhone === 'string' ? guestPhone : undefined,
        arrival: typeof arrival === 'string' ? arrival : '',
        departure: typeof departure === 'string' ? departure : undefined,
        rawPayload: { event: 'cancelled', source: 'dashboard', bookingId, beds24Response: data },
      }).catch((e) => console.error('❌ Cancel WhatsApp failed:', e))

    // Refresh availability cache so the freed dates are immediately visible
    // on the public calendar. The Beds24 webhook may not arrive for direct API calls.
    if ( session?.user?.id && userTokens ) {
      refreshRoomCache(
        session.user.id,
        String( propertyId ),
        String( roomId ),
        userTokens.accessToken,
        userTokens.refreshToken,
      ).catch( ( e ) => console.error( '[Cache] post-cancel refresh failed:', e ) )
    }
    
    // POST returns array of results
    if (Array.isArray(data) && data.length > 0) {
      const result = data[0]
      console.log('📦 First result:', JSON.stringify(result, null, 2))
      
      // Check for errors
      if (result.errors && Array.isArray(result.errors) && result.errors.length > 0) {
        const errorMessage = result.errors.map((e: any) => e.message || JSON.stringify(e)).join(', ')
        console.error('❌ Beds24 returned error:', errorMessage)
        return NextResponse.json(
          { error: 'Cancellation failed', details: errorMessage, beds24Response: data },
          { status: 400 }
        )
      }
      
      // Check for warnings (but still might be successful)
      if (result.warnings && Array.isArray(result.warnings) && result.warnings.length > 0) {
        console.log('⚠️ Beds24 returned warnings:', result.warnings)
        // If there are warnings but success=true, it's still OK
        if (result.success === true) {
          console.log('✅ Booking cancelled with warnings:', bookingId)
          await sendCancelWhatsApp()
          return NextResponse.json({ success: true, data, bookingId, warnings: result.warnings })
        }
      }
      
      // Check success
      if (result.success === true) {
        console.log('✅ Booking cancelled successfully:', bookingId)
        await sendCancelWhatsApp()
        return NextResponse.json({ success: true, data, bookingId })
      }
      
      // If success is false or undefined
      console.error('❌ Beds24 returned success=false or undefined:', result)
      return NextResponse.json(
        { error: 'Cancellation failed - Beds24 did not confirm success', beds24Response: data },
        { status: 400 }
      )
    }
    
    // Unexpected response
    console.error('❌ Unexpected response format:', data)
    return NextResponse.json(
      { error: 'Unexpected response format from Beds24', beds24Response: data },
      { status: 500 }
    )
  } catch (error) {
    console.error('❌ Unexpected error deleting booking:', {
      error,
      errorMessage: error instanceof Error ? error.message : String(error),
      bookingId,
    })
    return NextResponse.json(
      { 
        error: 'Failed to delete booking', 
        message: error instanceof Error ? error.message : 'Unknown error occurred',
        bookingId,
      },
      { status: 500 }
    )
  }
}
