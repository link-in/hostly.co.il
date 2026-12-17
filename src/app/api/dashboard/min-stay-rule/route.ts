/**
 * כלל מינימום הלילות של הנכס של המשתמש המחובר, לטפסי המחיר בלוח הבקרה.
 * משתמש דמו, או משתמש בלי נכס, מקבל את כלל ברירת המחדל.
 */
import { NextResponse } from 'next/server'
import { requireDashboardUser } from '@/lib/auth/dashboardAccess'
import { DEFAULT_MIN_STAY_RULE } from '@/lib/dashboard/minStay'
import { getMinStayRule } from '@/lib/pricing/minStayRuleStore'

export const dynamic = 'force-dynamic'

export async function GET() {
  const access = await requireDashboardUser()
  if (!access.ok) return access.response
  const { session, scope } = access

  if (session.user.isDemo) return NextResponse.json({ rule: DEFAULT_MIN_STAY_RULE })

  const rule = await getMinStayRule(scope.userId, scope.propertyId)
  return NextResponse.json({ rule })
}
