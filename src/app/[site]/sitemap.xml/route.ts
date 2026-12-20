/**
 * GET {address}.hostly.co.il/sitemap.xml (the subdomain proxy rewrites it here).
 * Lists the site's single page; 404 when no site lives at the address.
 */

import { findSiteLastModified } from '@/lib/landingBuilder/persistence/publishedSiteRepository'
import { buildSiteSitemapXml } from '@/lib/landingBuilder/publishing/crawlerFiles'
import { buildSiteHost, validateSiteAddress } from '@/lib/landingBuilder/siteAddress'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ site: string }> }) {
  const { site } = await params
  if (validateSiteAddress(site) !== null) return new Response('Not found', { status: 404 })

  const found = await findSiteLastModified(site).catch((error) => {
    console.error('[site-sitemap] Site lookup failed:', error)
    return undefined
  })
  if (found === undefined) return new Response('Unavailable', { status: 503 })
  if (found === null) return new Response('Not found', { status: 404 })

  return new Response(buildSiteSitemapXml(`https://${buildSiteHost(site)}`, found.lastModified), {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, s-maxage=3600' },
  })
}
