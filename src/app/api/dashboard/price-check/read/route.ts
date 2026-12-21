/**
 * Reads the price one channel shows for a stay. One channel per request, so
 * the page can show each result as it arrives and re-read a single channel.
 *
 * The page to open is built on the server from the saved listing link; the
 * request carries no address.
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { demoReading } from '@/lib/priceCheck/demo'
import { readChannel } from '@/lib/priceCheck/readChannel'
import { badRequest, requirePriceCheckRoom } from '@/lib/priceCheck/routeAccess'
import { firstIssueMessage, stayQuerySchema } from '@/lib/priceCheck/stay'
import { channelIdSchema } from '@/lib/priceCheck/types'

export const dynamic = 'force-dynamic'
/** Starting a browser and loading a booking site takes several seconds. */
export const maxDuration = 60

const readRequestSchema = z.object({
  channel: channelIdSchema,
  roomId: z.union([z.string(), z.number()]).optional(),
})

export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null)
  const target = readRequestSchema.safeParse(body)
  if (!target.success) return badRequest('יש לציין ערוץ לקריאה')

  const access = await requirePriceCheckRoom(target.data.roomId)
  if (!access.ok) return access.response

  const stay = stayQuerySchema.safeParse(body)
  if (!stay.success) return badRequest(firstIssueMessage(stay.error))

  if (access.isDemo) return NextResponse.json(demoReading(target.data.channel, stay.data))
  return NextResponse.json(await readChannel({ ...access.room, channel: target.data.channel, stay: stay.data }))
}
