/**
 * The listing links of a room on each channel.
 * GET returns them; POST saves them after checking that each one points at a
 * listing page of its own channel.
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { describeChannelSettings, loadChannelSettings, saveChannelLinks } from '@/lib/priceCheck/channelSettings'
import { channelLinksSchema } from '@/lib/priceCheck/channelTargets'
import { badRequest, requirePriceCheckRoom } from '@/lib/priceCheck/routeAccess'
import { firstIssueMessage } from '@/lib/priceCheck/stay'

export const dynamic = 'force-dynamic'

const DEMO_SETTINGS = describeChannelSettings(
  { airbnb: '', booking: '', direct: '' },
  { airbnb: false, booking: false, direct: false },
)
const NOT_AUTO_DETECTED = { airbnb: false, booking: false, direct: false }

export async function GET(request: NextRequest) {
  const access = await requirePriceCheckRoom(request.nextUrl.searchParams.get('roomId') ?? undefined)
  if (!access.ok) return access.response

  if (access.isDemo) return NextResponse.json(DEMO_SETTINGS)
  return NextResponse.json(await loadChannelSettings(access.room))
}

const roomIdSchema = z.object({ roomId: z.union([z.string(), z.number()]).optional() })

export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null)
  const target = roomIdSchema.safeParse(body)
  if (!target.success) return badRequest('הבקשה אינה תקינה')

  const access = await requirePriceCheckRoom(target.data.roomId)
  if (!access.ok) return access.response
  if (access.isDemo) return NextResponse.json({ error: 'בחשבון ההדגמה אי אפשר לשמור קישורים' }, { status: 403 })

  const links = channelLinksSchema.safeParse(body)
  if (!links.success) return badRequest(firstIssueMessage(links.error))

  const saved = await saveChannelLinks(access.room, links.data)
  if (!saved.ok) return NextResponse.json({ error: 'שמירת הקישורים נכשלה' }, { status: 500 })
  return NextResponse.json(describeChannelSettings(saved.links, NOT_AUTO_DETECTED))
}
