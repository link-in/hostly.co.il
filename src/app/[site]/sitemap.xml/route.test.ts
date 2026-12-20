import { beforeEach, describe, expect, it, vi } from 'vitest'
import { findSiteLastModified } from '@/lib/landingBuilder/persistence/publishedSiteRepository'
import { GET } from './route'

vi.mock('@/lib/landingBuilder/persistence/publishedSiteRepository', () => ({ findSiteLastModified: vi.fn() }))

const lookup = vi.mocked(findSiteLastModified)
const call = (site: string) => GET(new Request(`https://${site}.hostly.co.il/sitemap.xml`), { params: Promise.resolve({ site }) })

describe('GET /{site}/sitemap.xml', () => {
  beforeEach(() => {
    lookup.mockReset()
  })

  it("serves the site's sitemap as XML", async () => {
    lookup.mockResolvedValue({ lastModified: '2026-12-01T10:00:00Z' })
    const response = await call('nof-harim')
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('application/xml')
    const body = await response.text()
    expect(body).toContain('<loc>https://nof-harim.hostly.co.il/</loc>')
    expect(body).toContain('<lastmod>2026-12-01T10:00:00.000Z</lastmod>')
    expect(lookup).toHaveBeenCalledWith('nof-harim')
  })

  it('404s when no site lives at the address', async () => {
    lookup.mockResolvedValue(null)
    expect((await call('nobody-here')).status).toBe(404)
  })

  it('404s on an invalid or reserved address without querying', async () => {
    expect((await call('Bad_Address')).status).toBe(404)
    expect((await call('admin')).status).toBe(404)
    expect(lookup).not.toHaveBeenCalled()
  })

  it('503s when the lookup fails', async () => {
    lookup.mockRejectedValue(new Error('db down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await call('nof-harim')).status).toBe(503)
  })
})
