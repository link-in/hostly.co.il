import { describe, expect, it } from 'vitest'
import {
  formatClock,
  formatDay,
  formatShekels,
  guestsLabel,
  nightsLabel,
  priceCaption,
  runHeadline,
  sourceLabel,
  vatLine,
  verdictLabel,
  verdictTone,
} from './presentation'

/** Intl adds direction marks and a non-breaking space; the digits and the sign are what matter. */
const plain = (text: string) => text.replace(/[\u200e\u200f\u00a0\s]/g, '')

describe('formatShekels', () => {
  it('formats whole shekels without agorot', () => {
    expect(plain(formatShekels(1400))).toMatch(/^(₪1,400|1,400₪)$/)
  })

  it('keeps agorot when the amount has them', () => {
    expect(plain(formatShekels(1400.5))).toContain('1,400.5')
  })
})

describe('verdictLabel', () => {
  it('says how far above Beds24 the site is', () => {
    const label = verdictLabel({ verdict: 'site_higher', difference: 294, differencePercent: 21 })
    expect(label).toContain('גבוה')
    expect(plain(label)).toContain('294')
    expect(label).toContain('21%')
  })

  it('says how far below Beds24 the site is, without a minus sign', () => {
    const label = verdictLabel({ verdict: 'site_lower', difference: -400, differencePercent: -22.2 })
    expect(label).toContain('נמוך')
    expect(plain(label)).toContain('400')
    expect(label).toContain('22.2%')
    expect(label).not.toContain('-4')
  })

  it.each([
    ['match', 'תואם'],
    ['site_closed', 'פתוחה להזמנה'],
    ['site_open', 'אינה ניתנת להזמנה'],
    ['both_closed', 'תואם'],
  ] as const)('describes %s', (verdict, expected) => {
    expect(verdictLabel({ verdict, difference: null, differencePercent: null })).toContain(expected)
  })
})

describe('verdictTone', () => {
  it('is good only for a match, and bad for every disagreement', () => {
    expect(verdictTone('match')).toBe('good')
    expect(['site_higher', 'site_lower', 'site_closed', 'site_open'].map((verdict) => verdictTone(verdict as never))).toEqual([
      'bad',
      'bad',
      'bad',
      'bad',
    ])
    expect(verdictTone('both_closed')).toBe('neutral')
  })
})

describe('runHeadline', () => {
  it('waits while the sites are being read', () => {
    expect(runHeadline({ mismatches: 0, agreements: 0, unknown: 3 }, true).tone).toBe('neutral')
  })

  it('leads with the mismatches', () => {
    expect(runHeadline({ mismatches: 1, agreements: 2, unknown: 0 }, false)).toMatchObject({ tone: 'bad' })
    expect(runHeadline({ mismatches: 2, agreements: 1, unknown: 0 }, false).text).toContain('2')
  })

  it('is good only when every channel was compared and agrees', () => {
    expect(runHeadline({ mismatches: 0, agreements: 3, unknown: 0 }, false).tone).toBe('good')
  })

  it('does not call it a full match when a channel was not compared', () => {
    const headline = runHeadline({ mismatches: 0, agreements: 2, unknown: 1 }, false)
    expect(headline.tone).toBe('warn')
    expect(headline.text).toContain('לא הושווה')
  })

  it('says so when nothing could be compared', () => {
    expect(runHeadline({ mismatches: 0, agreements: 0, unknown: 3 }, false).tone).toBe('warn')
  })
})

describe('sourceLabel', () => {
  it('says the price was read from the site only when the site was read', () => {
    expect(sourceLabel({ source: 'browser', status: 'read', totalWithVat: null })).toContain('נקרא מעמוד הנכס')
    expect(sourceLabel({ source: 'browser', status: 'unavailable', totalWithVat: null })).toContain('נקרא מעמוד הנכס')
  })

  it('says when the site was read as a visitor from abroad', () => {
    expect(sourceLabel({ source: 'browser', status: 'read', totalWithVat: 1401 })).toContain('מחו"ל')
  })

  it.each(['failed', 'blocked', 'not_configured'] as const)('says the site was not read when the status is %s', (status) => {
    expect(sourceLabel({ source: 'browser', status, totalWithVat: null })).toBe('לא נקרא מהאתר')
  })
})

describe('a price shown without VAT', () => {
  it('marks the price of the site and shows the price with VAT as our own calculation', () => {
    expect(priceCaption({ status: 'read', totalWithVat: 1401 })).toContain('ללא מע"מ')
    expect(plain(vatLine({ totalWithVat: 1401 }) ?? '')).toContain('1,401')
    expect(vatLine({ totalWithVat: 1401 })).toContain('חישוב שלנו')
  })

  it('says nothing about VAT for a regular price', () => {
    expect(priceCaption({ status: 'read', totalWithVat: null })).not.toContain('מע"מ')
    expect(vatLine({ totalWithVat: null })).toBeNull()
  })
})

describe('labels', () => {
  it('names nights and guests in Hebrew', () => {
    expect(nightsLabel(1)).toBe('לילה אחד')
    expect(nightsLabel(3)).toBe('3 לילות')
    expect(guestsLabel(1, 0)).toBe('מבוגר אחד')
    expect(guestsLabel(2, 1)).toBe('2 מבוגרים, ילד אחד')
    expect(guestsLabel(2, 3)).toBe('2 מבוגרים, 3 ילדים')
  })

  it('formats a day, and leaves a broken value as it is', () => {
    expect(formatDay('2027-01-10')).toContain('10')
    expect(formatDay('not-a-date')).toBe('not-a-date')
  })

  it('formats a time, and gives nothing for a broken timestamp', () => {
    expect(formatClock('2026-12-21T10:05:00.000Z')).toMatch(/\d{1,2}:\d{2}/)
    expect(formatClock('nope')).toBe('')
  })
})
