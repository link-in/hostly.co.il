import { describe, expect, it } from 'vitest'
import type { NightlyRate } from '@/lib/landingBuilder/availability/nightlyRates'
import type { StayQuery } from '../stay'
import { parsePublishedNights, parseSiteQuote } from './directParse'

const stay: StayQuery = { checkIn: '2027-01-14', checkOut: '2027-01-17', adults: 2, children: 3 }
const ok = (body: unknown) => ({ status: 200, body })

describe('parseSiteQuote', () => {
  const breakdown = { nights: 3, numAdult: 2, numChild: 3, totalSurcharge: 450 }

  it('takes the price the site itself gives for the stay and the guests', () => {
    expect(parseSiteQuote(ok({ success: true, price: 2950, breakdown }), stay)).toEqual({
      status: 'read',
      total: 2950,
      priceText: null,
      message: null,
    })
  })

  it('accepts an answer that does not repeat the stay', () => {
    expect(parseSiteQuote(ok({ price: 2950 }), stay)).toMatchObject({ status: 'read', total: 2950 })
  })

  it.each([{ nights: 2 }, { numAdult: 1 }, { numChild: 0 }])('refuses a price worked out for another stay (%j)', (other) => {
    const result = parseSiteQuote(ok({ price: 2950, breakdown: { ...breakdown, ...other } }), stay)
    expect(result).toMatchObject({ status: 'failed', total: null })
  })

  it.each([
    [422, 'min_stay'],
    [409, 'unavailable'],
    [409, 'no_price'],
    [400, 'invalid'],
  ])('reports a refusal of the site with its own words (%s %s)', (status, code) => {
    const result = parseSiteQuote({ status, body: { error: 'הסיבה של האתר', code } }, stay)
    expect(result).toMatchObject({ status: 'unavailable', total: null })
    expect(result.message).toContain('הסיבה של האתר')
  })

  it('reports a fault of the site as failed, not as a refusal', () => {
    const result = parseSiteQuote({ status: 502, body: { error: 'לא ניתן לחשב מחיר כרגע', code: 'beds24' } }, stay)
    expect(result).toMatchObject({ status: 'failed', total: null })
  })

  it.each([
    [404, null],
    [200, null],
    [200, { price: 0 }],
    [200, { price: '1400' }],
    [500, { price: 1400 }],
  ])('shows no price for an answer without a usable one (%s %j)', (status, body) => {
    expect(parseSiteQuote({ status, body }, stay)).toMatchObject({ status: 'failed', total: null })
  })

  it.each([401, 403, 429])('reports a site that turns the reader away as blocked (%s)', (status) => {
    expect(parseSiteQuote({ status, body: null }, stay)).toMatchObject({ status: 'blocked', total: null })
  })
})

describe('parsePublishedNights', () => {
  const night = (date: string, price: number, extra: Partial<NightlyRate> = {}): NightlyRate => ({
    date,
    price,
    available: true,
    minStay: 1,
    ...extra,
  })
  const nights = [night('2027-01-14', 900), night('2027-01-15', 900), night('2027-01-16', 700), night('2027-01-17', 700)]

  it('adds up the nights the site serves, check-out day excluded, and says guests are not charged', () => {
    const result = parsePublishedNights(ok({ nights }), stay)
    expect(result).toMatchObject({ status: 'read', total: 2500 })
    expect(result.message).toContain('מספר האורחים')
  })

  it('is unavailable when a night of the stay is taken or missing', () => {
    const taken = [nights[0], night('2027-01-15', 900, { available: false }), nights[2]]
    expect(parsePublishedNights(ok({ nights: taken }), stay)).toMatchObject({ status: 'unavailable', total: null })
    expect(parsePublishedNights(ok({ nights: nights.slice(0, 2) }), stay)).toMatchObject({ status: 'unavailable', total: null })
  })

  it('is unavailable below the strictest minimum stay, and names it', () => {
    const strict = [nights[0], night('2027-01-15', 900, { minStay: 4 }), nights[2]]
    const result = parsePublishedNights(ok({ nights: strict }), stay)
    expect(result.status).toBe('unavailable')
    expect(result.message).toContain('4')
  })

  it.each([
    [200, { nights: [] }],
    [200, null],
    [404, { error: 'not_found' }],
    [503, { error: 'unavailable' }],
  ])('fails when the site gives no nights (%s %j)', (status, body) => {
    expect(parsePublishedNights({ status, body }, stay)).toMatchObject({ status: 'failed', total: null })
  })
})
