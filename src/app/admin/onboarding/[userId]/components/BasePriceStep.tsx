'use client'

import { useState } from 'react'
import { Button } from '@/components/ui'
import type { PropertyStepData } from '@/lib/onboarding/service'
import type { BasePriceResult } from '@/lib/onboarding/steps/pricing'
import { StepPanel } from './StepPanel'
import { useStepAction } from './useStepAction'
import { readData, type StepProps } from './stepProps'

export function BasePriceStep({ api, overview, record, status, onChanged }: StepProps) {
  const { running, error, run } = useStepAction(onChanged)
  const done = readData<BasePriceResult>(record)
  const [price, setPrice] = useState<number>(done.price ?? 500)
  // ריק: מינימום הלילות נקבע לכל לילה לפי הכלל של הנכס.
  const [minStay, setMinStay] = useState<string>(done.minStay !== undefined ? String(done.minStay) : '')
  const explicitMinStay = minStay.trim() === '' ? undefined : Number(minStay)
  const doneMinStayText = done.minStayRule
    ? `מינימום ${done.minStayRule.weekendMinStay} לילות בחמישי ושישי ו-${done.minStayRule.midweekMinStay} בשאר הלילות`
    : `מינימום ${done.minStay} לילות`
  const minStayInvalid = explicitMinStay !== undefined && (!Number.isInteger(explicitMinStay) || explicitMinStay < 1 || explicitMinStay > 60)
  const airbnbPrice = Math.round(price * overview.airbnbMultiplier)
  const propertySource = readData<PropertyStepData>(overview.steps.property).source
  const canKeepExistingPrices = propertySource === 'existing' || propertySource === 'airbnbImport'

  return (
    <StepPanel title="מחיר בסיס וזמינות" status={status} savedError={record?.error} actionError={error}>
      {status === 'skipped' && (
        <div className="alert alert-secondary small">דולג – נשמרו המחירים שכבר קיימים ב-Beds24.</div>
      )}
      {status === 'done' && (
        <div className="alert alert-success small">
          מחיר {done.price} ללילה, {doneMinStayText}, מ-{done.from} עד {done.to}.
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          run(() => api.setBasePrice({ price, ...(explicitMinStay !== undefined ? { minStay: explicitMinStay } : {}) }))
        }}
      >
        <div className="row g-3 mb-2">
          <div className="col-6">
            <label className="form-label fw-semibold" htmlFor="base-price">מחיר ללילה (₪)</label>
            <input id="base-price" type="number" className="form-control" min={1} value={price} onChange={(e) => setPrice(Number(e.target.value))} />
          </div>
          <div className="col-6">
            <label className="form-label fw-semibold" htmlFor="min-stay">מינימום לילות</label>
            <input
              id="min-stay"
              type="number"
              className="form-control"
              min={1}
              max={60}
              value={minStay}
              placeholder="לפי היום בשבוע"
              onChange={(e) => setMinStay(e.target.value)}
              aria-describedby="min-stay-hint"
            />
            <div id="min-stay-hint" className="form-text">ריק: לפי הכלל של הנכס (ברירת מחדל: 2 בחמישי ושישי, 1 בשאר הלילות)</div>
          </div>
        </div>
        <p className="text-muted small">
          המחיר ייקבע ל-12 החודשים הקרובים. ב-Airbnb המחיר יוצג כ-{airbnbPrice} ₪, אחרי מכפיל {overview.airbnbMultiplier}.
        </p>
        <div className="d-flex flex-wrap gap-2">
          <Button type="submit" variant="primary" loading={running} disabled={price <= 0 || minStayInvalid}>
            {running ? 'שומר...' : status === 'done' ? 'עדכן מחיר' : 'שמור מחיר'}
          </Button>
          {canKeepExistingPrices && status !== 'done' && status !== 'skipped' && (
            <Button type="button" variant="ghost" size="sm" disabled={running} onClick={() => run(() => api.skip('basePrice'))}>
              המחירים כבר מוגדרים ב-Beds24 – דלג
            </Button>
          )}
        </div>
      </form>
    </StepPanel>
  )
}
