import { describe, it, expect } from 'vitest'
import { DEFAULT_MIN_STAY_INPUT, defaultMinStayForNight, parseMinStayInput } from './minStay'

describe('parseMinStayInput', () => {
  // שדה ריק הוא ברירת המחדל: אין ערך מפורש, והמינימום נקבע לפי היום בשבוע.
  it('treats the default (empty) field as "no explicit value"', () => {
    expect(parseMinStayInput(DEFAULT_MIN_STAY_INPUT)).toEqual({ ok: true, value: undefined })
    expect(parseMinStayInput('   ')).toEqual({ ok: true, value: undefined })
  })

  it('accepts a whole number of nights and trims whitespace', () => {
    expect(parseMinStayInput(' 2 ')).toEqual({ ok: true, value: 2 })
    expect(parseMinStayInput('1')).toEqual({ ok: true, value: 1 })
  })

  it('rejects zero, negative, fractional and non-numeric values', () => {
    for (const raw of ['0', '-2', '1.5', 'abc']) {
      expect(parseMinStayInput(raw)).toEqual({ ok: false, error: 'מינימום לילות חייב להיות מספר שלם, 1 ומעלה.' })
    }
  })
})

describe('defaultMinStayForNight', () => {
  // דצמבר 2026: ה-17 הוא יום חמישי וה-18 יום שישי.
  it('requires 2 nights on Thursday and Friday nights', () => {
    expect(defaultMinStayForNight(new Date(2026, 11, 17))).toBe(2)
    expect(defaultMinStayForNight(new Date(2026, 11, 18))).toBe(2)
  })

  it('allows a single night from Saturday through Wednesday', () => {
    for (const day of [19, 20, 21, 22, 23]) {
      expect(defaultMinStayForNight(new Date(2026, 11, day))).toBe(1)
    }
  })
})
