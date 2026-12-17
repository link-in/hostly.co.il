/**
 * Beds24 credit tracking, shared by every Beds24 call: Beds24 grants each account a
 * fixed number of credits per 5-minute window and reports what is left in response
 * headers. The last snapshot is kept in memory (per server instance).
 */

/** Beds24 grants 100 credits per 5-minute window per account. */
export const MIN_CREDITS_BEFORE_CALL = 10

export interface CreditSnapshot {
  limit: number | null
  remaining: number | null
  resetsInSeconds: number | null
  requestCost: number | null
  observedAt: number
}

// The OpenAPI spec and the wiki FAQ document different header names.
const HEADER_NAMES = {
  limit: ['x-fivemincreditlimit', 'x-five-min-limit'],
  remaining: ['x-fivemincreditlimit-remaining', 'x-five-min-limit-remaining'],
  resetsIn: ['x-fivemincreditlimit-resetsin', 'x-five-min-limit-resets-in'],
  requestCost: ['x-requestcost', 'x-request-cost'],
} as const

/**
 * Each Beds24 account has its own credit window, so snapshots are kept per account.
 * The client cannot see which account the token manager picks for a user (their own
 * tokens or the master account), so the key is the Hostly user, or `master` for
 * calls made without one. Owners who share the master account each get their own
 * key: the guard is weaker for them, but one owner never blocks another.
 */
export const MASTER_CREDIT_KEY = 'master'
export const creditKey = (userId?: string): string => userId || MASTER_CREDIT_KEY

const snapshots = new Map<string, CreditSnapshot>()

function readNumericHeader(headers: Headers, names: readonly string[]): number | null {
  for (const name of names) {
    const raw = headers.get(name)
    if (raw === null) continue
    const value = Number(raw)
    if (Number.isFinite(value)) return value
  }
  return null
}

export function readCreditHeaders(headers: Headers, now = Date.now()): CreditSnapshot {
  return {
    limit: readNumericHeader(headers, HEADER_NAMES.limit),
    remaining: readNumericHeader(headers, HEADER_NAMES.remaining),
    resetsInSeconds: readNumericHeader(headers, HEADER_NAMES.resetsIn),
    requestCost: readNumericHeader(headers, HEADER_NAMES.requestCost),
    observedAt: now,
  }
}

export function recordCreditSnapshot(snapshot: CreditSnapshot, key = MASTER_CREDIT_KEY): void {
  if (snapshot.remaining === null) return
  snapshots.set(key, snapshot)
}

export function getLastCreditSnapshot(key = MASTER_CREDIT_KEY): CreditSnapshot | null {
  return snapshots.get(key) ?? null
}

/** Clears every account's snapshot (tests). */
export function resetCreditSnapshot(): void {
  snapshots.clear()
}

function windowHasReset(snapshot: CreditSnapshot, now: number): boolean {
  if (snapshot.resetsInSeconds === null) return false
  return now >= snapshot.observedAt + snapshot.resetsInSeconds * 1000
}

export type CreditBudgetCheck = { ok: true } | { ok: false; message: string; resetsInSeconds: number | null }

/** Whether a call now would likely exceed the shared 5-minute credit window. Never throws. */
export function checkCreditBudget(
  minRemaining = MIN_CREDITS_BEFORE_CALL,
  now = Date.now(),
  key = MASTER_CREDIT_KEY,
): CreditBudgetCheck {
  const snapshot = snapshots.get(key)
  if (!snapshot || snapshot.remaining === null) return { ok: true }
  if (windowHasReset(snapshot, now)) return { ok: true }
  if (snapshot.remaining >= minRemaining) return { ok: true }

  const resetsInSeconds = snapshot.resetsInSeconds === null
    ? null
    : Math.max(0, Math.ceil(snapshot.resetsInSeconds - (now - snapshot.observedAt) / 1000))

  return {
    ok: false,
    message: `מכסת הקרדיטים של Beds24 כמעט נוצלה (${snapshot.remaining} נותרו). נסה שוב בעוד ${resetsInSeconds ?? 'כמה'} שניות.`,
    resetsInSeconds,
  }
}
