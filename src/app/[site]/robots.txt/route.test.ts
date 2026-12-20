import { describe, expect, it } from 'vitest'
import { GET } from './route'

const call = (site: string) => GET(new Request(`https://${site}.hostly.co.il/robots.txt`), { params: Promise.resolve({ site }) })

describe('GET /{site}/robots.txt', () => {
  it("allows AI crawlers and points to the site's sitemap", async () => {
    const response = await call('nof-harim')
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('text/plain')
    const body = await response.text()
    expect(body).toContain('User-agent: Meta-ExternalAgent')
    expect(body).toContain('Sitemap: https://nof-harim.hostly.co.il/sitemap.xml')
  })

  it('404s on an invalid address', async () => {
    expect((await call('-bad-')).status).toBe(404)
  })
})
