import { describe, expect, it } from 'vitest'
import { AI_CRAWLER_USER_AGENTS, buildSiteRobotsTxt, buildSiteSitemapXml } from './crawlerFiles'

const SITE_URL = 'https://nof-harim.hostly.co.il'

describe('buildSiteRobotsTxt', () => {
  const robots = buildSiteRobotsTxt(SITE_URL)
  const groups = robots.split('\n\n').filter((group) => group.startsWith('User-agent:'))

  it('gives every crawler, including each AI assistant, the same rules', () => {
    expect(groups.map((group) => group.split('\n')[0])).toEqual(['User-agent: *', ...AI_CRAWLER_USER_AGENTS.map((agent) => `User-agent: ${agent}`)])
    const rules = groups.map((group) => group.split('\n').slice(1).join('\n'))
    expect(new Set(rules).size).toBe(1)
  })

  it('allows the site and its availability API but not private areas', () => {
    expect(groups[0]).toContain('Allow: /\n')
    expect(groups[0]).toContain('Allow: /api/sites/')
    expect(groups[0]).toContain('Disallow: /api/')
    expect(groups[0]).toContain('Disallow: /dashboard/')
  })

  it("points to the site's own sitemap", () => {
    expect(robots.trimEnd().split('\n').at(-1)).toBe(`Sitemap: ${SITE_URL}/sitemap.xml`)
  })
})

describe('buildSiteSitemapXml', () => {
  it('lists the site with its last publish time', () => {
    const xml = buildSiteSitemapXml(SITE_URL, '2026-12-01T10:00:00+00:00')
    expect(xml).toContain('<loc>https://nof-harim.hostly.co.il/</loc>')
    expect(xml).toContain('<lastmod>2026-12-01T10:00:00.000Z</lastmod>')
    expect(xml.split('\n')[0]).toBe('<?xml version="1.0" encoding="UTF-8"?>')
  })

  it('omits lastmod when unknown', () => {
    expect(buildSiteSitemapXml(SITE_URL, null)).not.toContain('<lastmod>')
  })
})
