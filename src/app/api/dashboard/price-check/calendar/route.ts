/**
 * Nightly prices, closed nights and minimum stays for the date picker of the
 * price-check page: the same data the direct booking site shows its guests.
 */
import { NextRequest, NextResponse } from 'next/server'
import { getRoomAvailability } from '@/lib/landingBuilder/availability/serverAvailability'
import { demoCalendar } from '@/lib/priceCheck/demo'
import { requirePriceCheckRoom } from '@/lib/priceCheck/routeAccess'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const access = await requirePriceCheckRoom(request.nextUrl.searchParams.get('roomId') ?? undefined)
  if (!access.ok) return access.response

  if (access.isDemo) return NextResponse.json({ nights: demoCalendar() })

  const nights = await getRoomAvailability({ userId: access.room.userId, roomId: access.room.roomId })
  if (!nights) return NextResponse.json({ error: 'לא ניתן לטעון את לוח המחירים' }, { status: 502 })
  return NextResponse.json({ nights })
}
