import { describe, it, expect } from 'vitest'
import { escapeNonAscii, isValidSignature, resolveVerificationChallenge, signPayload } from './webhookSecurity'

const SECRET = 'app-secret'
const BODY = '{"object":"whatsapp_business_account","entry":[{"id":"1","changes":[]}]}'

describe('isValidSignature', () => {
  it('accepts the HMAC of the exact raw body', () => {
    expect(isValidSignature(BODY, signPayload(BODY, SECRET), SECRET)).toBe(true)
  })

  it('accepts an upper-case hex digest', () => {
    const signature = signPayload(BODY, SECRET)
    expect(isValidSignature(BODY, `sha256=${signature.slice(7).toUpperCase()}`, SECRET)).toBe(true)
  })

  it('rejects a body changed after signing, even by whitespace', () => {
    expect(isValidSignature(`${BODY} `, signPayload(BODY, SECRET), SECRET)).toBe(false)
  })

  it('accepts Hebrew text signed in Meta’s escaped-unicode form', () => {
    const hebrewBody = '{"text":{"body":"מה פנוי? 😀"}}'
    const signedEscaped = signPayload('{"text":{"body":"\\u05de\\u05d4 \\u05e4\\u05e0\\u05d5\\u05d9? \\ud83d\\ude00"}}', SECRET)
    expect(isValidSignature(hebrewBody, signedEscaped, SECRET)).toBe(true)
  })

  it('still accepts Hebrew text signed over the raw bytes', () => {
    const hebrewBody = '{"text":{"body":"שלום"}}'
    expect(isValidSignature(hebrewBody, signPayload(hebrewBody, SECRET), SECRET)).toBe(true)
  })

  it('rejects the escaped form signed with another secret', () => {
    const hebrewBody = '{"text":{"body":"שלום"}}'
    expect(isValidSignature(hebrewBody, signPayload(escapeNonAscii(hebrewBody), 'other-secret'), SECRET)).toBe(false)
  })

  it('rejects a signature made with another secret', () => {
    expect(isValidSignature(BODY, signPayload(BODY, 'other-secret'), SECRET)).toBe(false)
  })

  it.each([null, '', 'sha256=', 'sha1=abc', 'sha256=zz', signPayload(BODY, SECRET).slice(7)])('rejects header %j', (header) => {
    expect(isValidSignature(BODY, header, SECRET)).toBe(false)
  })
})

describe('resolveVerificationChallenge', () => {
  const params = (values: Record<string, string>) => new URLSearchParams(values)

  it('echoes the challenge for a matching subscribe request', () => {
    expect(
      resolveVerificationChallenge(params({ 'hub.mode': 'subscribe', 'hub.verify_token': 'verify', 'hub.challenge': '1158201444' }), 'verify'),
    ).toBe('1158201444')
  })

  it.each<Record<string, string>>([
    { 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': '1' },
    { 'hub.mode': 'unsubscribe', 'hub.verify_token': 'verify', 'hub.challenge': '1' },
    { 'hub.verify_token': 'verify', 'hub.challenge': '1' },
    { 'hub.mode': 'subscribe', 'hub.verify_token': 'verify' },
    { 'hub.mode': 'subscribe', 'hub.verify_token': 'verify', 'hub.challenge': '<script>' },
  ])('refuses %j', (values) => {
    expect(resolveVerificationChallenge(params(values), 'verify')).toBeNull()
  })
})
