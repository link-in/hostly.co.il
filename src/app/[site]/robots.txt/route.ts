/**
 * GET {address}.hostly.co.il/robots.txt (the subdomain proxy rewrites it here).
 * The main domain keeps serving `public/robots.txt`.
 */

import { buildSiteRobotsTxt } from '@/lib/landingBuilder/publishing/crawlerFiles'
import { buildSiteHost, validateSiteAddress } from '@/lib/landingBuilder/siteAddress'

export async function GET(_request: Request, { params }: { params: Promise<{ site: string }> }) {
  const { site } = await params
  if (validateSiteAddress(site) !== null) return new Response('Not found', { status: 404 })

  return new Response(buildSiteRobotsTxt(`https://${buildSiteHost(site)}`), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, s-maxage=86400' },
  })
}
