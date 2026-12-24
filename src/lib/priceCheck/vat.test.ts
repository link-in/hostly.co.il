import { describe, expect, it } from 'vitest'
import { MATCH_TOLERANCE } from './comparison'
import { addVat } from './vat'

describe('addVat', () => {
  it('adds 18% and rounds to whole shekels', () => {
    expect(addVat(1000)).toBe(1180)
    expect(addVat(2119)).toBe(2500)
  })

  it('gets back to the full price within the comparison tolerance, however the site rounded', () => {
    for (let full = 100; full <= 6000; full += 7) {
      const withoutVat = full / 1.18
      for (const shown of [Math.floor(withoutVat), Math.round(withoutVat), Math.ceil(withoutVat)]) {
        expect(Math.abs(addVat(shown) - full)).toBeLessThanOrEqual(MATCH_TOLERANCE)
      }
    }
  })
})
