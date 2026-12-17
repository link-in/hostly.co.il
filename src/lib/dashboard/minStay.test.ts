import { describe, it, expect } from 'vitest'
import { DEFAULT_MIN_STAY_INPUT, DEFAULT_MIN_STAY_RULE, defaultMinStayForNight, minStayRuleSchema, parseMinStayInput, parseMinStayRuleResponse } from './minStay'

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

describe('defaultMinStayForNight with a property rule', () => {
  const rule = { weekendMinStay: 3, midweekMinStay: 2 }

  it('uses the property values instead of the defaults', () => {
    expect(defaultMinStayForNight(new Date(2026, 11, 17), rule)).toBe(3)
    expect(defaultMinStayForNight(new Date(2026, 11, 20), rule)).toBe(2)
  })
})

describe('minStayRuleSchema', () => {
  it('accepts whole numbers from 1 to 365', () => {
    expect(minStayRuleSchema.safeParse({ weekendMinStay: 2, midweekMinStay: 1 }).success).toBe(true)
    expect(minStayRuleSchema.safeParse({ weekendMinStay: 365, midweekMinStay: 1 }).success).toBe(true)
  })

  it.each([
    [{ weekendMinStay: 0, midweekMinStay: 1 }],
    [{ weekendMinStay: 2, midweekMinStay: 1.5 }],
    [{ weekendMinStay: 366, midweekMinStay: 1 }],
    [{ weekendMinStay: 2 }],
    [{ weekendMinStay: 2, midweekMinStay: 1, extra: true }],
  ])('rejects %j', (rule) => {
    expect(minStayRuleSchema.safeParse(rule).success).toBe(false)
  })
})

describe('parseMinStayRuleResponse', () => {
  it('reads the rule from the route response', () => {
    expect(parseMinStayRuleResponse({ rule: { weekendMinStay: 3, midweekMinStay: 2 } })).toEqual({ weekendMinStay: 3, midweekMinStay: 2 })
  })

  it.each([[null], [{}], [{ rule: { weekendMinStay: 0, midweekMinStay: 1 } }], ['oops']])(
    'falls back to the default rule for %j',
    (json) => {
      expect(parseMinStayRuleResponse(json)).toEqual(DEFAULT_MIN_STAY_RULE)
    },
  )
})
