import type { z } from 'zod'
import { callBeds24 } from '@/lib/beds24/client'
import { hasBeds24Failure } from '@/lib/beds24/responseFailure'
import { assertCreditBudget } from './credits'
import { creditKey, MIN_CREDITS_BEFORE_CALL } from '@/lib/beds24/credits'
import { logOnboardingCall } from './auditLog'
import { resolveBeds24Tokens } from './tokens'
import { Beds24RequestError, CreditBudgetError } from './errors'

export interface OnboardingCallContext {
  userId: string
  step: string
}

export interface Beds24Request<T> {
  method: 'GET' | 'POST'
  path: string
  query?: Record<string, string | number | boolean | undefined>
  body?: unknown
  schema: z.ZodType<T>
}

export { hasBeds24Failure }

/**
 * Every onboarding call to Beds24, on top of the shared client: the credit budget is
 * checked before every call (reads too), every call is logged to onboarding_audit_log,
 * and failures are thrown as onboarding errors.
 */
export async function beds24Request<T>(ctx: OnboardingCallContext, req: Beds24Request<T>): Promise<T> {
  const tokens = await resolveBeds24Tokens(ctx.userId)
  // Without the user's own tokens the call runs on the master account.
  const accountUserId = tokens ? ctx.userId : undefined
  assertCreditBudget(MIN_CREDITS_BEFORE_CALL, Date.now(), creditKey(accountUserId))

  const result = await callBeds24(
    {
      userId: accountUserId,
      tokens,
      source: `onboarding.${ctx.step}`,
      enforceCreditBudget: false,
      audit: (entry) =>
        logOnboardingCall({
          userId: ctx.userId,
          step: ctx.step,
          method: entry.method,
          path: entry.path,
          httpStatus: entry.httpStatus,
          success: entry.success,
          error: entry.error,
          credits: entry.credits,
        }),
    },
    req,
  )

  if (result.ok) return result.data
  if (result.creditExhausted) {
    throw new CreditBudgetError(`נגמרו הקרדיטים ב-Beds24: ${result.error}`, result.credits?.resetsInSeconds ?? null)
  }
  if (result.status === 0) throw new Error(result.error)
  throw new Beds24RequestError(result.error || 'שגיאת Beds24', result.body)
}
