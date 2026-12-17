/**
 * קריאת כלל מינימום הלילות של נכס מהטבלה `property_settings`.
 * נכס בלי שורה, או סביבה שבה ההגירה עדיין לא הורצה, מקבלים את כלל ברירת המחדל,
 * כך שהקוד עובד גם לפני שההגירה 012 הוחלה.
 */
import { createServiceRoleClient } from '@/lib/supabase/server'
import { DEFAULT_MIN_STAY_RULE, minStayRuleSchema, type MinStayRule } from '@/lib/dashboard/minStay'

interface PropertySettingsRow {
  weekend_min_stay: number
  midweek_min_stay: number
}

/** הופך שורה מהטבלה לכלל בדוק. שורה לא תקינה מחזירה את ברירת המחדל. */
export function ruleFromRow(row: PropertySettingsRow | null | undefined): MinStayRule {
  if (!row) return DEFAULT_MIN_STAY_RULE
  const parsed = minStayRuleSchema.safeParse({ weekendMinStay: row.weekend_min_stay, midweekMinStay: row.midweek_min_stay })
  return parsed.success ? parsed.data : DEFAULT_MIN_STAY_RULE
}

export async function getMinStayRule(userId: string, propertyId: string | undefined): Promise<MinStayRule> {
  if (!propertyId) return DEFAULT_MIN_STAY_RULE
  try {
    const { data, error } = await createServiceRoleClient()
      .from('property_settings')
      .select('weekend_min_stay, midweek_min_stay')
      .eq('user_id', userId)
      .eq('property_id', propertyId)
      .maybeSingle()
    if (error) {
      console.warn('[minStayRule] property_settings read failed, using the default rule:', error.message)
      return DEFAULT_MIN_STAY_RULE
    }
    return ruleFromRow(data as PropertySettingsRow | null)
  } catch (error) {
    console.warn('[minStayRule] property_settings read threw, using the default rule:', error instanceof Error ? error.message : String(error))
    return DEFAULT_MIN_STAY_RULE
  }
}
