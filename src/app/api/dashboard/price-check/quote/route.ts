/**
 * The price Beds24 gives for a stay: its own offer for the dates and guests,
 * with the nightly rows that explain it. Read-only.
 */
import { NextRequest, NextResponse } from 'next/server'
import { loadBeds24Quote } from '@/lib/priceCheck/beds24QuoteLoader'
import { demoQuote } from '@/lib/priceCheck/demo'
import { badRequest, requirePriceCheckRoom } from '@/lib/priceCheck/routeAccess'
import { firstIssueMessage, stayQuerySchema } from '@/lib/priceCheck/stay'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const access = await requirePriceCheckRoom(params.get('roomId') ?? undefined)
  if (!access.ok) return access.response

  const stay = stayQuerySchema.safeParse({
    checkIn: params.get('checkIn') ?? undefined,
    checkOut: params.get('checkOut') ?? undefined,
    adults: params.get('adults') ?? undefined,
    children: params.get('children') ?? undefined,
  })
  if (!stay.success) return badRequest(firstIssueMessage(stay.error))

  if (access.isDemo) return NextResponse.json(demoQuote(stay.data))
  return NextResponse.json(await loadBeds24Quote({ ...access.room, stay: stay.data }))
}
