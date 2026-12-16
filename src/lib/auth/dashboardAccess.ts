/**
 * שער הכניסה של נתיבי לוח הבקרה: בלי משתמש מחובר אין גישה,
 * והמשתמש רשאי לגעת רק בנכס ובחדרים שמוגדרים בחשבון שלו.
 * אין נפילה למשתני סביבה: מי שלא מחובר מקבל 401.
 */
import { NextResponse } from 'next/server'
import { getServerSession, type Session } from 'next-auth'
import { authOptions } from '@/lib/auth/authOptions'
import { parseRoomIds } from '@/lib/rooms/roomIds'

export interface DashboardScope {
  userId: string
  /** חסר כשלמשתמש עדיין אין נכס מוגדר. */
  propertyId: string | undefined
  /** החדרים של המשתמש, לפי הסדר שבחשבון. הראשון הוא ברירת המחדל. */
  roomIds: string[]
}

export type DashboardAccess =
  | { ok: true; session: Session; scope: DashboardScope }
  | { ok: false; response: NextResponse }

export type RoomResolution = { ok: true; roomId: string | undefined } | { ok: false; response: NextResponse }

const UNAUTHORIZED_MESSAGE = 'Unauthorized'
const FOREIGN_ROOM_MESSAGE = 'החדר אינו שייך למשתמש'

export function buildDashboardScope(user: Pick<Session['user'], 'id' | 'propertyId' | 'roomId'>): DashboardScope {
  return {
    userId: user.id,
    propertyId: String(user.propertyId ?? '').trim() || undefined,
    roomIds: parseRoomIds(user.roomId),
  }
}

export async function requireDashboardUser(): Promise<DashboardAccess> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return { ok: false, response: NextResponse.json({ error: UNAUTHORIZED_MESSAGE }, { status: 401 }) }
  }
  return { ok: true, session, scope: buildDashboardScope(session.user) }
}

/** מזהה חדר כפי שהגיע מהלקוח: מספר, מחרוזת, או השדה הגולמי מהחשבון (`id:name,id:name`). */
function normalizeRequestedRoomId(requested: unknown): string | undefined {
  if (typeof requested !== 'string' && typeof requested !== 'number') return undefined
  return parseRoomIds(String(requested))[0]
}

/**
 * החדר שהבקשה תפעל עליו. בלי חדר מבוקש חוזר החדר הראשון של המשתמש;
 * חדר מבוקש שאינו של המשתמש נדחה ב-403.
 */
export function resolveRoomId(scope: DashboardScope, requested: unknown): RoomResolution {
  const roomId = normalizeRequestedRoomId(requested)
  if (roomId === undefined) {
    return { ok: true, roomId: scope.roomIds[0] }
  }
  if (!scope.roomIds.includes(roomId)) {
    return { ok: false, response: NextResponse.json({ error: FOREIGN_ROOM_MESSAGE }, { status: 403 }) }
  }
  return { ok: true, roomId }
}
