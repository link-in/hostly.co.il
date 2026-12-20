/**
 * AI assistants that answer guests from the web. They are already covered by `*`; listing them keeps
 * them allowed even if a stricter `*` rule is added later.
 */
export const AI_CRAWLER_USER_AGENTS = [
  'Meta-ExternalAgent',
  'Meta-ExternalFetcher',
  'facebookexternalhit',
  'OAI-SearchBot',
  'ChatGPT-User',
  'GPTBot',
  'Google-Extended',
  'PerplexityBot',
  'ClaudeBot',
  'Claude-SearchBot',
] as const

const SITE_ROBOTS_RULES = ['Allow: /', 'Allow: /api/sites/', 'Disallow: /api/', 'Disallow: /dashboard/', 'Disallow: /admin/']

/** A crawler obeys only its most specific group, so every group repeats the same rules. */
export function buildSiteRobotsTxt(siteUrl: string): string {
  const groups = ['*', ...AI_CRAWLER_USER_AGENTS].map((agent) => [`User-agent: ${agent}`, ...SITE_ROBOTS_RULES].join('\n'))
  return `${groups.join('\n\n')}\n\nSitemap: ${siteUrl}/sitemap.xml\n`
}

const escapeXml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

export function buildSiteSitemapXml(siteUrl: string, lastModified: string | null): string {
  const lastmod = lastModified ? `\n    <lastmod>${escapeXml(new Date(lastModified).toISOString())}</lastmod>` : ''
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    `  <url>\n    <loc>${escapeXml(`${siteUrl}/`)}</loc>${lastmod}\n    <changefreq>daily</changefreq>\n  </url>`,
    '</urlset>',
    '',
  ].join('\n')
}
