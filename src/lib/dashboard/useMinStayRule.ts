'use client'

import { useEffect, useState } from 'react'
import { DEFAULT_MIN_STAY_RULE, parseMinStayRuleResponse, type MinStayRule } from '@/lib/dashboard/minStay'

/**
 * כלל מינימום הלילות של הנכס, לטפסי המחיר. עד שהתשובה מגיעה, או אם הבקשה נכשלה,
 * חל כלל ברירת המחדל, כך שהטופס אף פעם לא נחסם בגלל הבקשה הזאת.
 */
export function useMinStayRule(): MinStayRule {
  const [rule, setRule] = useState<MinStayRule>(DEFAULT_MIN_STAY_RULE)

  useEffect(() => {
    let cancelled = false
    fetch('/api/dashboard/min-stay-rule')
      .then((response) => (response.ok ? response.json() : null))
      .then((json) => {
        if (!cancelled) setRule(parseMinStayRuleResponse(json))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  return rule
}
