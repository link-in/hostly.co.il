import { describe, it, expect, beforeEach, vi } from 'vitest'
import { parseIncomingMessages } from '../incomingMessages'
import { simulatorSender } from '../sender'
import { appendSimulatorEntry, clearSimulatorThread, readSimulatorThread } from './outbox'
import { SIMULATOR_PHONE_NUMBER_ID, buildSimulatedWebhook } from './webhookPayload'

const PHONE = '+972501234567'
const ACTION_ID = '7d2c9a8e-4f1b-4c3d-9e6a-1b2c3d4e5f60'
const now = new Date('2026-10-22T18:00:00.000Z')

beforeEach(() => clearSimulatorThread(PHONE))

describe('buildSimulatedWebhook', () => {
  it('produces a text message the real parser accepts', () => {
    const [message] = parseIncomingMessages(buildSimulatedWebhook(PHONE, { kind: 'text', text: 'שלום' }, SIMULATOR_PHONE_NUMBER_ID, now), SIMULATOR_PHONE_NUMBER_ID)
    expect(message).toMatchObject({ kind: 'text', text: 'שלום', fromE164: PHONE, receivedAt: new Date(Math.floor(now.getTime() / 1000) * 1000) })
  })

  it('produces a button press the real parser accepts', () => {
    const body = buildSimulatedWebhook(PHONE, { kind: 'button', id: `confirm:${ACTION_ID}`, title: 'אשר' })
    expect(parseIncomingMessages(body)).toMatchObject([{ kind: 'button', decision: 'confirm', actionId: ACTION_ID }])
  })

  it('gives every simulated message its own id, so dedupe does not swallow repeats', () => {
    const ids = [1, 2].map(() => parseIncomingMessages(buildSimulatedWebhook(PHONE, { kind: 'text', text: 'שוב' }))[0].messageId)
    expect(new Set(ids).size).toBe(2)
  })
})

describe('simulator outbox', () => {
  it('keeps the phone thread in order and separate per phone', () => {
    appendSimulatorEntry(PHONE, { direction: 'in', text: 'שלום' }, now)
    appendSimulatorEntry('+972509999999', { direction: 'in', text: 'אחר' }, now)
    appendSimulatorEntry(PHONE, { direction: 'out', text: 'היי' }, now)

    expect(readSimulatorThread(PHONE).map((entry) => [entry.direction, entry.text])).toEqual([
      ['in', 'שלום'],
      ['out', 'היי'],
    ])
    clearSimulatorThread('+972509999999')
  })

  it('returns a copy that callers cannot mutate', () => {
    appendSimulatorEntry(PHONE, { direction: 'in', text: 'שלום' }, now)
    readSimulatorThread(PHONE).pop()
    expect(readSimulatorThread(PHONE)).toHaveLength(1)
  })
})

describe('simulatorSender', () => {
  it('shows a button message with confirm and reject buttons on the phone screen', async () => {
    const result = await simulatorSender({ kind: 'confirm_buttons', to: PHONE, body: 'לחסום?', actionId: ACTION_ID })

    expect(result).toMatchObject({ ok: true })
    expect(readSimulatorThread(PHONE)).toMatchObject([
      {
        direction: 'out',
        text: 'לחסום?',
        buttons: [
          { id: `confirm:${ACTION_ID}`, title: 'אשר' },
          { id: `reject:${ACTION_ID}`, title: 'בטל' },
        ],
      },
    ])
  })

  it('shows a plain text reply without buttons', async () => {
    await simulatorSender({ kind: 'text', to: PHONE, body: 'הכול פנוי.' })
    expect(readSimulatorThread(PHONE)).toMatchObject([{ direction: 'out', text: 'הכול פנוי.', buttons: [] }])
  })
})

describe('getSimulatorConfig', () => {
  const env = {
    WHATSAPP_ASSISTANT_ENABLED: 'true',
    WHATSAPP_ASSISTANT_TRANSPORT: 'simulator',
    WHATSAPP_APP_SECRET: 'secret',
    WHATSAPP_VERIFY_TOKEN: 'verify',
    AI_ASSISTANT_ENABLED: 'true',
    ANTHROPIC_API_KEY: 'k',
  }

  beforeEach(() => {
    vi.unstubAllEnvs()
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
  })

  it('is available in development with the simulator transport', async () => {
    const { getSimulatorConfig } = await import('./availability')
    expect(getSimulatorConfig('development')).toMatchObject({ transport: 'simulator' })
  })

  it('is never available in production', async () => {
    const { getSimulatorConfig } = await import('./availability')
    expect(getSimulatorConfig('production')).toBeNull()
  })

  it('is not available when the transport is Meta', async () => {
    vi.stubEnv('WHATSAPP_ASSISTANT_TRANSPORT', 'meta')
    vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 't')
    vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', '1')
    const { getSimulatorConfig } = await import('./availability')
    expect(getSimulatorConfig('development')).toBeNull()
  })

  it('is not available when the assistant itself is off', async () => {
    vi.stubEnv('AI_ASSISTANT_ENABLED', 'false')
    const { getSimulatorConfig } = await import('./availability')
    expect(getSimulatorConfig('development')).toBeNull()
  })
})
