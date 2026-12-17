/** Onboarding view of the shared Beds24 credit tracking (`src/lib/beds24/credits.ts`). */
import { checkCreditBudget, MASTER_CREDIT_KEY, MIN_CREDITS_BEFORE_CALL } from '@/lib/beds24/credits'
import { CreditBudgetError } from './errors'

export {
  getLastCreditSnapshot,
  readCreditHeaders,
  recordCreditSnapshot,
  resetCreditSnapshot,
  type CreditSnapshot,
} from '@/lib/beds24/credits'

/** Throws before a call that would likely exceed the shared 5-minute credit window. */
export function assertCreditBudget(minRemaining = MIN_CREDITS_BEFORE_CALL, now = Date.now(), key = MASTER_CREDIT_KEY): void {
  const check = checkCreditBudget(minRemaining, now, key)
  if (!check.ok) throw new CreditBudgetError(check.message, check.resetsInSeconds)
}
