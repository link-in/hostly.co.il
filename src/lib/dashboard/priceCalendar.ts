/**
 * בונה את רשומות לוח השנה שנשלחות ל-Beds24 בעדכון מחיר לתאריכים שנבחרו.
 * לוגיקה טהורה (ללא I/O ובלי React) כדי שאפשר לבדוק אותה בקלות.
 */
import { buildDateRanges } from '@/lib/dashboard/calendarDates'
import { DEFAULT_MIN_STAY_RULE, defaultMinStayForNight, type MinStayRule } from '@/lib/dashboard/minStay'

export interface PriceCalendarEntry {
  from: string
  to: string
  minStay: number
  price1: number
  numAvail: 1
  override: 'none'
}

function groupDatesByMinStay(dates: Date[], minStayOverride: number | undefined, rule: MinStayRule): Map<number, Date[]> {
  const groups = new Map<number, Date[]>()
  for (const date of dates) {
    const minStay = minStayOverride ?? defaultMinStayForNight(date, rule)
    groups.set(minStay, [...(groups.get(minStay) ?? []), date])
  }
  return groups
}

/**
 * מחיר אחד לכל התאריכים. מינימום הלילות:
 * - `minStayOverride` הוגדר: אותו ערך לכל התאריכים.
 * - לא הוגדר: לכל לילה לפי היום בשבוע, לפי הכלל של הנכס (ברירת מחדל: 2 בחמישי ושישי, 1 בשאר).
 * לילות רצופים עם אותו מינימום מאוחדים לטווח אחד.
 */
export function buildPriceCalendar(
  dates: Date[],
  price: number,
  minStayOverride?: number,
  rule: MinStayRule = DEFAULT_MIN_STAY_RULE,
): PriceCalendarEntry[] {
  const entries: PriceCalendarEntry[] = []
  for (const [minStay, group] of groupDatesByMinStay(dates, minStayOverride, rule)) {
    for (const range of buildDateRanges(group)) {
      entries.push({ from: range.from, to: range.to, minStay, price1: price, numAvail: 1, override: 'none' })
    }
  }
  return entries.sort((a, b) => a.from.localeCompare(b.from))
}
