import { describe, expect, it } from 'vitest'
import { initialStayFromParams, todayIso, toStayQuery } from './initialStay'

const TODAY = '2026-12-21'
const params = (query: string) => new URLSearchParams(query)
const EMPTY = { range: { checkIn: null, checkOut: null }, autoRun: false }

describe('todayIso', () => {
  it('is the local calendar day, also just after midnight east of UTC', () => {
    // 00:30 local time: `toISOString()` would still give the previous day in UTC+2.
    expect(todayIso(new Date(2026, 11, 21, 0, 30))).toBe('2026-12-21')
  })
})

describe('initialStayFromParams', () => {
  it('opens empty without dates in the link', () => {
    expect(initialStayFromParams(params(''), TODAY)).toEqual(EMPTY)
  })

  it('takes the dates from the link', () => {
    expect(initialStayFromParams(params('checkIn=2027-01-10&checkOut=2027-01-12&room=100'), TODAY)).toEqual({
      range: { checkIn: '2027-01-10', checkOut: '2027-01-12' },
      autoRun: false,
    })
  })

  it('runs at once when the link asks for it', () => {
    expect(initialStayFromParams(params('checkIn=2027-01-10&checkOut=2027-01-12&auto=true'), TODAY).autoRun).toBe(true)
  })

  it.each([
    ['dates in the past', 'checkIn=2026-12-01&checkOut=2026-12-03&auto=true'],
    ['a check-out before the check-in', 'checkIn=2027-01-12&checkOut=2027-01-10&auto=true'],
    ['a broken date', 'checkIn=2027-13-45&checkOut=2027-01-10&auto=true'],
    ['only a check-in', 'checkIn=2027-01-10&auto=true'],
  ])('ignores %s and does not run', (_label, query) => {
    expect(initialStayFromParams(params(query), TODAY)).toEqual(EMPTY)
  })
})

describe('toStayQuery', () => {
  it('builds the stay once both dates are chosen', () => {
    expect(toStayQuery({ checkIn: '2027-01-10', checkOut: '2027-01-12' }, 3, 1)).toEqual({
      checkIn: '2027-01-10',
      checkOut: '2027-01-12',
      adults: 3,
      children: 1,
    })
  })

  it('is null while the dates are incomplete', () => {
    expect(toStayQuery({ checkIn: '2027-01-10', checkOut: null }, 2, 0)).toBeNull()
    expect(toStayQuery({ checkIn: null, checkOut: null }, 2, 0)).toBeNull()
  })
})
