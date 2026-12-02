import { createHmac, timingSafeEqual } from 'node:crypto'

const SIGNATURE_PREFIX = 'sha256='
const CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{1,256}$/

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export function signPayload(rawBody: string, appSecret: string): string {
  return SIGNATURE_PREFIX + createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex')
}

/** Meta signs the payload with every non-ASCII character written as a lowercase `\uXXXX` escape. */
export function escapeNonAscii(text: string): string {
  return text.replace(/[^\x00-\x7f]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

/**
 * Checks Meta's `X-Hub-Signature-256` header: an HMAC-SHA256 of the body keyed with the app secret.
 * Messages with Hebrew text are signed over their escaped form, so both forms are accepted; either way
 * the secret is required. The body must be verified before it is parsed.
 */
export function isValidSignature(rawBody: string, signatureHeader: string | null, appSecret: string): boolean {
  if (!signatureHeader?.startsWith(SIGNATURE_PREFIX)) return false
  const signature = signatureHeader.toLowerCase()
  if (safeEqual(signature, signPayload(rawBody, appSecret))) return true
  const escaped = escapeNonAscii(rawBody)
  return escaped !== rawBody && safeEqual(signature, signPayload(escaped, appSecret))
}

/** Meta's one-time subscription handshake: echo `hub.challenge` only when the verify token matches. */
export function resolveVerificationChallenge(params: URLSearchParams, verifyToken: string): string | null {
  const challenge = params.get('hub.challenge') ?? ''
  if (params.get('hub.mode') !== 'subscribe') return null
  if (!safeEqual(params.get('hub.verify_token') ?? '', verifyToken)) return null
  return CHALLENGE_PATTERN.test(challenge) ? challenge : null
}
