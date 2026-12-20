import { describe, expect, it } from 'vitest'
import { MAX_DEEP_LINK_NIGHTS, buildStayDeepLinkTemplate, parseStayDeepLink } from './stayDeepLink'

describe('parseStayDeepLink', () => {
  it('reads check-in, check-out and guests', () => {
    expect(parseStayDeepLink({ checkin: '2027-01-08', checkout: '2027-01-10', guests: '4' })).toEqual({
      checkIn: '2027-01-08',
      checkOut: '2027-01-10',
      guests: 4,
    })
  })

  it('keeps the stay when guests is missing or invalid', () => {
    const stay = { checkIn: '2027-01-08', checkOut: '2027-01-10', guests: null }
    expect(parseStayDeepLink({ checkin: '2027-01-08', checkout: '2027-01-10' })).toEqual(stay)
    for (const guests of ['0', '-2', '2.5', 'two', '', '31']) {
      expect(parseStayDeepLink({ checkin: '2027-01-08', checkout: '2027-01-10', guests })).toEqual(stay)
    }
  })

  it('uses the first value of a repeated parameter', () => {
    expect(parseStayDeepLink({ checkin: ['2027-01-08', '2027-02-01'], checkout: '2027-01-10' })?.checkIn).toBe('2027-01-08')
  })

  it.each([
    ['no dates', {}],
    ['only check-in', { checkin: '2027-01-08' }],
    ['not a date', { checkin: 'tomorrow', checkout: '2027-01-10' }],
    ['impossible day', { checkin: '2027-02-30', checkout: '2027-03-02' }],
    ['check-out before check-in', { checkin: '2027-01-10', checkout: '2027-01-08' }],
    ['zero nights', { checkin: '2027-01-08', checkout: '2027-01-08' }],
    ['too long', { checkin: '2027-01-01', checkout: '2027-12-31' }],
  ])('ignores %s', (_label, params) => {
    expect(parseStayDeepLink(params)).toBeNull()
  })

  it(`allows exactly ${MAX_DEEP_LINK_NIGHTS} nights`, () => {
    expect(parseStayDeepLink({ checkin: '2027-01-01', checkout: '2027-03-02' })).not.toBeNull()
    expect(parseStayDeepLink({ checkin: '2027-01-01', checkout: '2027-03-03' })).toBeNull()
  })
})

describe('buildStayDeepLinkTemplate', () => {
  it('names the same parameters the parser reads', () => {
    expect(buildStayDeepLinkTemplate('https://nof.hostly.co.il')).toBe(
      'https://nof.hostly.co.il/?checkin={checkin}&checkout={checkout}&guests={guests}',
    )
  })
})
