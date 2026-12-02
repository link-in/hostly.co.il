import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { signPayload } from '@/lib/ai-assistant/whatsapp/webhookSecurity'

const assistantEnabled = vi.hoisted(() => ({ value: true }))
const deferred = vi.hoisted(() => ({ tasks: [] as (() => Promise<void>)[] }))

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (task: () => Promise<void>) => deferred.tasks.push(task),
}))
vi.mock('@/lib/ai-assistant/config', () => ({
  isAssistantEnabled: () => assistantEnabled.value,
  getAssistantConfig: () => ({ enabled: true, provider: 'google', apiKey: 'k', modelId: 'm', rateLimitPerHour: 30 }),
}))
vi.mock('@/lib/ai-assistant/whatsapp/processMessage', () => ({
  createProcessDeps: vi.fn(() => ({ marker: 'deps' })),
  processIncomingMessage: vi.fn(async () => undefined),
}))

import { processIncomingMessage } from '@/lib/ai-assistant/whatsapp/processMessage'
import { GET, POST } from './route'

const URL_BASE = 'http://localhost/api/whatsapp-webhook'
const ENV = {
  WHATSAPP_ASSISTANT_ENABLED: 'true',
  WHATSAPP_ASSISTANT_TRANSPORT: 'simulator',
  WHATSAPP_APP_SECRET: 'app-secret',
  WHATSAPP_VERIFY_TOKEN: 'verify-token',
  WHATSAPP_ACCESS_TOKEN: '',
  WHATSAPP_PHONE_NUMBER_ID: '1',
  WHATSAPP_GRAPH_API_VERSION: '',
}

function verificationRequest(token: string) {
  return new NextRequest(`${URL_BASE}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=987654`)
}

function signedPost(body: string, signature: string | null) {
  return new NextRequest(URL_BASE, {
    method: 'POST',
    body,
    headers: signature ? { 'x-hub-signature-256': signature } : {},
  })
}

function webhookBody(texts: string[]) {
  return JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: '1' },
              messages: texts.map((body, i) => ({ from: '972501234567', id: `wamid.${i}`, timestamp: '1', type: 'text', text: { body } })),
            },
          },
        ],
      },
    ],
  })
}

beforeEach(() => {
  assistantEnabled.value = true
  deferred.tasks = []
  vi.mocked(processIncomingMessage).mockClear()
  vi.unstubAllEnvs()
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value)
})

describe('GET /api/whatsapp-webhook', () => {
  it('echoes the challenge as plain text for the right verify token', async () => {
    const response = await GET(verificationRequest('verify-token'))
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('987654')
  })

  it('refuses a wrong verify token', async () => {
    expect((await GET(verificationRequest('nope'))).status).toBe(403)
  })

  it('hides the endpoint when WhatsApp is disabled', async () => {
    vi.stubEnv('WHATSAPP_ASSISTANT_ENABLED', 'false')
    expect((await GET(verificationRequest('verify-token'))).status).toBe(404)
  })

  it('hides the endpoint when the assistant itself is disabled', async () => {
    assistantEnabled.value = false
    expect((await GET(verificationRequest('verify-token'))).status).toBe(404)
  })

  it('hides the endpoint when the WhatsApp configuration is invalid', async () => {
    vi.stubEnv('WHATSAPP_VERIFY_TOKEN', '')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await GET(verificationRequest('verify-token'))).status).toBe(404)
  })
})

describe('POST /api/whatsapp-webhook', () => {
  it('acknowledges first, then processes every message in order', async () => {
    const body = webhookBody(['ראשונה', 'שנייה'])
    const response = await POST(signedPost(body, signPayload(body, 'app-secret')))

    expect(response.status).toBe(200)
    expect(processIncomingMessage).not.toHaveBeenCalled()

    await Promise.all(deferred.tasks.map((task) => task()))
    const texts = vi.mocked(processIncomingMessage).mock.calls.map(([message]) => (message as { text: string }).text)
    expect(texts).toEqual(['ראשונה', 'שנייה'])
  })

  it('acknowledges a status-only call without scheduling work', async () => {
    const body = '{"object":"whatsapp_business_account","entry":[]}'
    expect((await POST(signedPost(body, signPayload(body, 'app-secret')))).status).toBe(200)
    expect(deferred.tasks).toHaveLength(0)
  })

  it('acknowledges a signed body that is not JSON without scheduling work', async () => {
    const body = 'not json'
    expect((await POST(signedPost(body, signPayload(body, 'app-secret')))).status).toBe(200)
    expect(deferred.tasks).toHaveLength(0)
  })

  it('rejects a missing or wrong signature before reading the messages', async () => {
    const body = webhookBody(['שלום'])
    expect((await POST(signedPost(body, null))).status).toBe(401)
    expect((await POST(signedPost(body, signPayload(body, 'other')))).status).toBe(401)
    expect(deferred.tasks).toHaveLength(0)
  })
})
