import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import nextConfig from '../../../../next.config'

/**
 * Files the browser packages open through computed paths. The build cannot see
 * them, so on the server they exist only when the config names them.
 */
describe('files shipped with the price reader', () => {
  const included = nextConfig.outputFileTracingIncludes?.['/api/dashboard/price-check/read'] ?? []

  it.each(['./node_modules/@sparticuz/chromium/bin/**', './node_modules/playwright-core/browsers.json'])('ships %s', (entry) => {
    expect(included).toContain(entry)
    expect(existsSync(path.resolve(process.cwd(), entry.replace('/**', '')))).toBe(true)
  })

  it('keeps the browser packages outside the bundle', () => {
    expect(nextConfig.serverExternalPackages).toEqual(expect.arrayContaining(['playwright-core', '@sparticuz/chromium']))
  })
})
