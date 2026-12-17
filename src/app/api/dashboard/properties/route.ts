import { NextResponse } from 'next/server'
import { requireDashboardUser } from '@/lib/auth/dashboardAccess'
import { fetchWithTokenRefresh } from '@/lib/beds24/tokenManager'

export const dynamic = 'force-dynamic'

const DEFAULT_BASE_URL = 'https://api.beds24.com/v2'

const getBaseUrl = () => process.env.BEDS24_API_BASE_URL ?? DEFAULT_BASE_URL

/**
 * The Beds24 token can belong to an account shared by several hosts,
 * so only the user's own property is ever returned.
 */
function keepOwnProperty(data: unknown, propertyId: string): unknown {
  const isOwn = (property: unknown) =>
    Boolean(property) && typeof property === 'object' && String((property as { id?: unknown }).id) === propertyId

  if (Array.isArray(data)) return data.filter(isOwn)
  if (data && typeof data === 'object' && Array.isArray((data as { data?: unknown }).data)) {
    const list = (data as { data: unknown[] }).data.filter(isOwn)
    return { ...data, data: list, count: list.length }
  }
  return { data: [], count: 0 }
}

export async function GET() {
  const access = await requireDashboardUser()
  if (!access.ok) return access.response
  const { session, scope } = access

  if (!scope.propertyId) {
    return NextResponse.json({ error: 'Missing propertyId — complete onboarding to set up your property.' }, { status: 400 })
  }
  const propertyId = scope.propertyId

  const url = new URL(`${getBaseUrl()}/properties`)
  url.searchParams.set('id', propertyId)

  console.log('🔍 Fetching properties list')

  // Prepare user-specific tokens if available
  const userTokens = session?.user?.beds24Token && session?.user?.beds24RefreshToken
    ? { accessToken: session.user.beds24Token, refreshToken: session.user.beds24RefreshToken }
    : undefined

  if (userTokens) {
    console.log('🔑 Using user-specific Beds24 tokens for properties')
  } else {
    console.log('🌍 Using global Beds24 tokens for properties')
  }

  try {
    const response = await fetchWithTokenRefresh(url.toString(), {}, userTokens, session?.user?.id)

    if (!response.ok) {
      const details = await response.text()
      return NextResponse.json(
        { error: 'Beds24 request failed', status: response.status, details },
        { status: 502 }
      )
    }

    const data = await response.json()
    return NextResponse.json(keepOwnProperty(data, propertyId))
  } catch (error) {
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
