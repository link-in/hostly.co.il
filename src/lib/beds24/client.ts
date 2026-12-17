/**
 * The shared Beds24 client: one place for the URL, tokens, credit tracking,
 * failure detection, credit-exhaustion marking, response validation and the
 * write log.
 *
 * It never throws for a Beds24 failure — it returns `{ ok: false, … }` — so
 * callers that treat Beds24 as optional (cache refresh, booking overlay) keep
 * their non-fatal behaviour. The onboarding client wraps it and throws.
 *
 * Policy (owner decision, 17.12.2026):
 * - Writes (POST) are refused before sending when the 5-minute credit window is
 *   nearly used up. Reads always go through until Beds24 itself refuses.
 * - Writes are logged to `beds24_write_log`; reads are not.
 */
import type { z } from 'zod'
import { fetchWithTokenRefresh } from '@/lib/beds24/tokenManager'
import { extractErrorMessages, isBeds24CreditError, markBeds24Suspended } from '@/lib/beds24/creditGuard'
import { hasBeds24Failure } from '@/lib/beds24/responseFailure'
import { checkCreditBudget, creditKey, MIN_CREDITS_BEFORE_CALL, readCreditHeaders, recordCreditSnapshot, type CreditSnapshot } from '@/lib/beds24/credits'
import { logBeds24Write, type Beds24WriteLogEntry } from '@/lib/beds24/writeLog'

export const getBeds24BaseUrl = (): string => process.env.BEDS24_API_BASE_URL ?? 'https://api.beds24.com/v2'

export type Beds24QueryValue = string | number | boolean | undefined | null | readonly string[]

export interface Beds24CallContext {
  /** Hostly user the call is for: token persistence, suspension marking, the write log. */
  userId?: string
  /** The user's own tokens; without them the master account tokens are used. */
  tokens?: { accessToken: string; refreshToken: string }
  /** Who is calling, for the write log, e.g. `dashboard.rooms`. */
  source: string
  /** Override the default policy (refuse writes only). */
  enforceCreditBudget?: boolean
  /** Override the default logger (writes only, to beds24_write_log). Return nothing to skip. */
  audit?: (entry: Beds24WriteLogEntry) => Promise<void> | void
  /** What to store as the payload of a logged write. Defaults to the request body. */
  logPayload?: unknown
}

export interface Beds24Call<T> {
  method: 'GET' | 'POST'
  path: string
  query?: Record<string, Beds24QueryValue>
  body?: unknown
  /** Validates the response body; a mismatch is reported as a failure. */
  schema?: z.ZodType<T>
}

export type Beds24Failure = {
  ok: false
  /** HTTP status; 429 when refused before sending (credits), 0 on a network error. */
  status: number
  error: string
  body: unknown
  creditExhausted: boolean
  /** True when the client refused the call itself and nothing was sent. */
  refused: boolean
  credits?: CreditSnapshot
}

export type Beds24Result<T> = { ok: true; status: number; data: T; credits: CreditSnapshot } | Beds24Failure

export function buildBeds24Url(path: string, query?: Record<string, Beds24QueryValue>): string {
  const url = new URL(`${getBeds24BaseUrl()}${path}`)
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null) continue
    if (Array.isArray(value)) for (const item of value) url.searchParams.append(key, item)
    else url.searchParams.set(key, String(value))
  }
  return url.toString()
}

function parseBody(text: string): unknown {
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function describeFailure(status: number, body: unknown): string {
  const messages = extractErrorMessages(body ?? {}).filter(Boolean)
  return messages.length ? Array.from(new Set(messages)).join('; ') : `Beds24 החזירה ${status}`
}

export async function callBeds24<T = unknown>(ctx: Beds24CallContext, call: Beds24Call<T>): Promise<Beds24Result<T>> {
  const isWrite = call.method !== 'GET'
  const audit = ctx.audit ?? (isWrite ? logBeds24Write : undefined)
  const logEntry = (fields: Pick<Beds24WriteLogEntry, 'httpStatus' | 'success' | 'error' | 'credits'>): Beds24WriteLogEntry => ({
    userId: ctx.userId,
    source: ctx.source,
    method: call.method,
    path: call.path,
    payload: isWrite ? (ctx.logPayload ?? call.body) : undefined,
    ...fields,
  })

  if (ctx.enforceCreditBudget ?? isWrite) {
    const budget = checkCreditBudget(MIN_CREDITS_BEFORE_CALL, Date.now(), creditKey(ctx.userId))
    if (!budget.ok) {
      await audit?.(logEntry({ httpStatus: null, success: false, error: budget.message }))
      return { ok: false, status: 429, error: budget.message, body: undefined, creditExhausted: false, refused: true }
    }
  }

  let response: Response
  try {
    response = await fetchWithTokenRefresh(
      buildBeds24Url(call.path, call.query),
      {
        method: call.method,
        headers: { 'content-type': 'application/json' },
        body: call.body === undefined ? undefined : JSON.stringify(call.body),
      },
      ctx.tokens,
      ctx.userId,
    )
  } catch (err) {
    const error = `לא ניתן להתחבר ל-Beds24: ${err instanceof Error ? err.message : String(err)}`
    await audit?.(logEntry({ httpStatus: null, success: false, error }))
    return { ok: false, status: 0, error, body: undefined, creditExhausted: false, refused: false }
  }

  const credits = readCreditHeaders(response.headers)
  recordCreditSnapshot(credits, creditKey(ctx.userId))
  let body: unknown
  let unreadable = false
  try {
    body = parseBody(await response.text())
  } catch {
    unreadable = true
  }
  const creditExhausted = isBeds24CreditError(response.status, body)

  if (!response.ok || unreadable || hasBeds24Failure(body) || creditExhausted) {
    const error = unreadable && response.ok ? 'לא ניתן לקרוא את תשובת Beds24' : describeFailure(response.status, body)
    if (creditExhausted && ctx.userId) await markBeds24Suspended(ctx.userId, error).catch(() => {})
    await audit?.(logEntry({ httpStatus: response.status, success: false, error, credits }))
    return { ok: false, status: response.status, error, body, creditExhausted, refused: false, credits }
  }

  if (call.schema) {
    const parsed = call.schema.safeParse(body)
    if (!parsed.success) {
      const error = `תגובה לא צפויה מ-Beds24 עבור ${call.path}`
      await audit?.(logEntry({ httpStatus: response.status, success: false, error, credits }))
      return { ok: false, status: response.status, error, body, creditExhausted: false, refused: false, credits }
    }
    await audit?.(logEntry({ httpStatus: response.status, success: true, credits }))
    return { ok: true, status: response.status, data: parsed.data, credits }
  }

  await audit?.(logEntry({ httpStatus: response.status, success: true, credits }))
  return { ok: true, status: response.status, data: body as T, credits }
}
