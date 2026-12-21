import { describe, expect, it } from 'vitest'
import { cleanSiteText, mentionsForeignCurrency, parseAmount, parseShekels } from './money'

describe('cleanSiteText', () => {
  it('drops direction marks and collapses whitespace', () => {
    expect(cleanSiteText('\u2068\u200f1,400 \u200f₪\u2069\u00a0 סה"כ\n')).toBe('1,400 ₪ סה"כ')
  })

  it('treats missing text as empty', () => {
    expect(cleanSiteText(null)).toBe('')
  })
})

describe('parseShekels', () => {
  it.each([
    ['1,400 ₪', 1400],
    ['₪1,400', 1400],
    ['₪ 2,720', 2720],
    ['\u2068\u200f12,345.50 \u200f₪\u2069', 12345.5],
    ['700₪ ללילה', 700],
  ])('reads %s', (text, expected) => {
    expect(parseShekels(text)).toBe(expected)
  })

  it.each([['$380'], ['380 USD'], ['אין מחיר'], [''], [null]])('finds no shekel amount in %s', (text) => {
    expect(parseShekels(text)).toBeNull()
  })
})

describe('parseAmount', () => {
  it('rejects text that is not a number', () => {
    expect(parseAmount('abc')).toBeNull()
  })
})

describe('mentionsForeignCurrency', () => {
  it('notices dollars and euros but not shekels', () => {
    expect(mentionsForeignCurrency('$380 total')).toBe(true)
    expect(mentionsForeignCurrency('350 EUR')).toBe(true)
    expect(mentionsForeignCurrency('1,400 ₪')).toBe(false)
  })
})
