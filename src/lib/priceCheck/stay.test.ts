import { describe, expect, it } from 'vitest'
import { firstIssueMessage, MAX_STAY_NIGHTS, stayNights, stayQuerySchema, totalGuests } from './stay'

const parse = (input: unknown) => stayQuerySchema.safeParse(input)

describe('stayQuerySchema', () => {
  it('accepts a stay and fills in the default guests', () => {
    const result = parse({ checkIn: '2027-01-10', checkOut: '2027-01-12' })
    expect(result.success && result.data).toEqual({ checkIn: '2027-01-10', checkOut: '2027-01-12', adults: 2, children: 0 })
  })

  it('reads guest counts sent as query-string text', () => {
    const result = parse({ checkIn: '2027-01-10', checkOut: '2027-01-12', adults: '4', children: '1' })
    expect(result.success && totalGuests(result.data)).toBe(5)
  })

  it.each([
    ['a check-out on the check-in day', { checkIn: '2027-01-10', checkOut: '2027-01-10' }],
    ['a check-out before the check-in', { checkIn: '2027-01-10', checkOut: '2027-01-08' }],
    ['a date that does not exist', { checkIn: '2027-02-30', checkOut: '2027-03-02' }],
    ['a date in another format', { checkIn: '10/01/2027', checkOut: '2027-01-12' }],
    ['a missing check-out', { checkIn: '2027-01-10' }],
    ['no adults', { checkIn: '2027-01-10', checkOut: '2027-01-12', adults: 0 }],
    ['a negative number of children', { checkIn: '2027-01-10', checkOut: '2027-01-12', children: -1 }],
    ['half a guest', { checkIn: '2027-01-10', checkOut: '2027-01-12', adults: 2.5 }],
  ])('rejects %s', (_label, input) => {
    expect(parse(input).success).toBe(false)
  })

  it('rejects a stay longer than the limit and says why', () => {
    const result = parse({ checkIn: '2027-01-01', checkOut: '2027-03-01' })
    expect(result.success).toBe(false)
    if (!result.success) expect(firstIssueMessage(result.error)).toContain(String(MAX_STAY_NIGHTS))
  })
})

describe('stayNights', () => {
  it('lists the nights up to, but not including, the check-out day', () => {
    expect(stayNights({ checkIn: '2027-01-30', checkOut: '2027-02-02' })).toEqual(['2027-01-30', '2027-01-31', '2027-02-01'])
  })
})
