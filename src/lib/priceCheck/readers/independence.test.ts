import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The check exists to find out whether Beds24 and the booking sites agree. A
 * reader that takes a price from Beds24, or from Hostly's copy of it, would
 * always report a match. See `.cursor/rules/price-check.mdc`.
 */
const PRICE_CHECK = path.resolve(process.cwd(), 'src/lib/priceCheck')
const OUR_OWN_PRICES = /beds24|\/lib\/availability|serverAvailability|siteAvailability|supabase|\/lib\/pricing/i

const readerFiles = readdirSync(path.join(PRICE_CHECK, 'readers'))
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .map((name) => path.join('readers', name))

const importsOf = (file: string): string[] =>
  Array.from(
    readFileSync(path.join(PRICE_CHECK, file), 'utf8').matchAll(/(?:from\s+|import\(\s*|import\s+)['"]([^'"]+)['"]/g),
    (match) => match[1],
  )

describe('the readers do not depend on our own price data', () => {
  it.each([...readerFiles, 'readChannel.ts'])('%s', (file) => {
    expect(importsOf(file).filter((source) => OUR_OWN_PRICES.test(source))).toEqual([])
  })
})
