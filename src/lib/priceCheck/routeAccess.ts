/**
 * The gate of every price-check route: a logged-in user, and a room that
 * belongs to that user.
 */
import { NextResponse } from 'next/server'
import { requireDashboardUser, resolveRoomId } from '@/lib/auth/dashboardAccess'
import type { RoomRef } from './channelSettings'

export type PriceCheckAccess = { ok: true; room: RoomRef; isDemo: boolean } | { ok: false; response: NextResponse }

const DEMO_ROOM_ID = 'demo'
const NO_ROOM_MESSAGE = 'לא הוגדרה יחידה לחשבון'

export const badRequest = (message: string): NextResponse => NextResponse.json({ error: message }, { status: 400 })

export async function requirePriceCheckRoom(requestedRoomId: unknown): Promise<PriceCheckAccess> {
  const access = await requireDashboardUser()
  if (!access.ok) return access
  const room = resolveRoomId(access.scope, requestedRoomId)
  if (!room.ok) return room

  const isDemo = Boolean(access.session.user.isDemo)
  const roomId = room.roomId ?? (isDemo ? DEMO_ROOM_ID : undefined)
  if (!roomId) return { ok: false, response: badRequest(NO_ROOM_MESSAGE) }

  return { ok: true, isDemo, room: { userId: access.scope.userId, propertyId: access.scope.propertyId, roomId } }
}
