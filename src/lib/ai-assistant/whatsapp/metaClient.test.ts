import { describe, it, expect, vi } from 'vitest'
import type { WhatsAppConfig } from './config'
import { buildSendUrl, sendViaMeta } from './metaClient'

const config: WhatsAppConfig = {
  enabled: true,
  transport: 'meta',
  appSecret: 'secret',
  verifyToken: 'verify',
  accessToken: 'token-123',
  phoneNumberId: '1098765',
  graphApiVersion: 'v23.0',
}

const message = { kind: 'text', to: '+972501234567', body: 'שלום' } as const

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('buildSendUrl', () => {
  it('targets the phone number messages endpoint', () => {
    expect(buildSendUrl(config)).toBe('https://graph.facebook.com/v23.0/1098765/messages')
  })
})

describe('sendViaMeta', () => {
  it('posts the payload with the bearer token and returns the message id', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ messages: [{ id: 'wamid.1' }] }))

    const result = await sendViaMeta(config, message, { fetch: fetchMock })

    expect(result).toEqual({ ok: true, messageId: 'wamid.1' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://graph.facebook.com/v23.0/1098765/messages')
    expect(init?.method).toBe('POST')
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer token-123')
    expect(JSON.parse(init?.body as string)).toMatchObject({ to: '972501234567', type: 'text', text: { body: 'שלום' } })
  })

  it('reports missing credentials without calling Meta', async () => {
    const fetchMock = vi.fn<typeof fetch>()
    const result = await sendViaMeta({ ...config, accessToken: undefined }, message, { fetch: fetchMock })
    expect(result).toMatchObject({ ok: false, kind: 'not_configured' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects an invalid recipient without calling Meta', async () => {
    const fetchMock = vi.fn<typeof fetch>()
    const result = await sendViaMeta(config, { ...message, to: '0501234567' }, { fetch: fetchMock })
    expect(result).toMatchObject({ ok: false, kind: 'invalid_message' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('surfaces the Meta error message on an HTTP failure', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ error: { message: 'Recipient not allowed', code: 131030 } }, 400))
    expect(await sendViaMeta(config, message, { fetch: fetchMock })).toEqual({
      ok: false,
      kind: 'http',
      status: 400,
      message: 'Recipient not allowed',
    })
  })

  it('falls back to the status code when the error body is not JSON', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response('bad gateway', { status: 502 }))
    expect(await sendViaMeta(config, message, { fetch: fetchMock })).toMatchObject({ kind: 'http', message: 'HTTP 502' })
  })

  it('reports network failures', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new Error('ECONNRESET'))
    expect(await sendViaMeta(config, message, { fetch: fetchMock })).toMatchObject({ ok: false, kind: 'network', message: 'ECONNRESET' })
  })

  it('rejects a success response without a message id', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ messages: [] }))
    expect(await sendViaMeta(config, message, { fetch: fetchMock })).toMatchObject({ ok: false, kind: 'invalid_response' })
  })
})
