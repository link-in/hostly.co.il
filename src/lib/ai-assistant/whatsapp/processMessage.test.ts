import { describe, it, expect, vi } from 'vitest'
import type { AssistantContext } from '../context'
import type { IncomingMessage } from './incomingMessages'
import { processIncomingMessage, type ProcessDeps } from './processMessage'
import { CONTEXT_REPLIES, GENERIC_ERROR_REPLY, IDENTITY_REPLIES, RATE_LIMIT_REPLY, UNSUPPORTED_REPLY } from './replies'

const PHONE = '+972501234567'
const ACTION_ID = '7d2c9a8e-4f1b-4c3d-9e6a-1b2c3d4e5f60'
const now = new Date('2026-10-22T18:00:00.000Z')
const base = { messageId: 'wamid.1', fromE164: PHONE, receivedAt: now, profileName: 'צור' }
const textMessage: IncomingMessage = { ...base, kind: 'text', text: 'מה פנוי מחר?' }
const context: AssistantContext = {
  userId: 'u-1',
  displayName: 'צור',
  channel: 'whatsapp',
  properties: [{ propertyId: 306559, rooms: [{ roomId: 638851, name: 'חדר 1' }] }],
}
const blockAction = {
  actionType: 'block_dates' as const,
  payload: {
    propertyId: 306559,
    roomId: 638851,
    roomName: 'חדר 1',
    from: '2026-10-29',
    to: '2026-10-29',
    checkIn: '2026-10-29',
    checkOut: '2026-10-30',
    nights: 1,
    reason: 'תחזוקה',
  },
}

function makeDeps(overrides: Partial<ProcessDeps> = {}): ProcessDeps {
  let sent = 0
  return {
    assistantConfig: { enabled: true, provider: 'google', apiKey: 'k', modelId: 'gemini-test', rateLimitPerHour: 30 },
    send: vi.fn<ProcessDeps['send']>(async () => ({ ok: true, messageId: `wamid.out.${++sent}` })),
    createModel: vi.fn(() => 'model' as never),
    now: () => now,
    identifySender: vi.fn<ProcessDeps['identifySender']>().mockResolvedValue({ ok: true, userId: 'u-1', linkId: 'l-1', newlyLinked: false }),
    recordInboundMessage: vi.fn<ProcessDeps['recordInboundMessage']>().mockResolvedValue('recorded'),
    recordOutboundMessage: vi.fn<ProcessDeps['recordOutboundMessage']>().mockResolvedValue(undefined),
    loadAssistantContext: vi.fn<ProcessDeps['loadAssistantContext']>().mockResolvedValue({ ok: true, context }),
    loadRecentHistory: vi
      .fn<ProcessDeps['loadRecentHistory']>()
      .mockResolvedValue([{ direction: 'inbound', content: { kind: 'text', text: 'מה פנוי מחר?' }, created_at: now.toISOString() }]),
    checkRateLimit: vi.fn<ProcessDeps['checkRateLimit']>().mockResolvedValue({ allowed: true }),
    logRequest: vi.fn<ProcessDeps['logRequest']>().mockResolvedValue('req-1'),
    recordUsage: vi.fn<ProcessDeps['recordUsage']>().mockResolvedValue(undefined),
    runWhatsAppTurn: vi.fn<ProcessDeps['runWhatsAppTurn']>().mockResolvedValue({ text: 'מחר הכול פנוי.', proposals: [] }),
    confirmPendingAction: vi.fn<ProcessDeps['confirmPendingAction']>().mockResolvedValue({ ok: true, status: 'executed', message: 'התאריכים נחסמו.' }),
    rejectPendingAction: vi.fn<ProcessDeps['rejectPendingAction']>().mockResolvedValue({ ok: true, status: 'rejected', message: 'הפעולה בוטלה.' }),
    ...overrides,
  }
}

const sentBodies = (deps: ProcessDeps) => vi.mocked(deps.send).mock.calls.map(([message]) => message)

describe('processIncomingMessage — text', () => {
  it('runs the assistant on the stored history and replies with its answer', async () => {
    const deps = makeDeps()
    await processIncomingMessage(textMessage, deps)

    expect(deps.recordInboundMessage).toHaveBeenCalledWith('u-1', textMessage, now)
    expect(deps.logRequest).toHaveBeenCalledWith('u-1', 'whatsapp', 'gemini-test')
    expect(vi.mocked(deps.runWhatsAppTurn).mock.calls[0][0]).toMatchObject({
      context,
      messages: [{ role: 'user', content: 'מה פנוי מחר?' }],
    })
    expect(sentBodies(deps)).toEqual([{ kind: 'text', to: PHONE, body: 'מחר הכול פנוי.' }])
    expect(deps.recordOutboundMessage).toHaveBeenCalledWith('u-1', { kind: 'text', text: 'מחר הכול פנוי.' }, 'wamid.out.1', now)
  })

  it('sends the answer, then a button message built from the stored proposal', async () => {
    const deps = makeDeps({
      runWhatsAppTurn: vi.fn<ProcessDeps['runWhatsAppTurn']>().mockResolvedValue({
        text: 'הכנתי חסימה.',
        proposals: [{ actionId: ACTION_ID, action: blockAction }],
      }),
    })
    await processIncomingMessage(textMessage, deps)

    const [answer, buttons] = sentBodies(deps)
    expect(answer).toEqual({ kind: 'text', to: PHONE, body: 'הכנתי חסימה.' })
    expect(buttons).toMatchObject({ kind: 'confirm_buttons', to: PHONE, actionId: ACTION_ID })
    expect((buttons as { body: string }).body).toContain('לילות: 29.10 (לילה אחד)')
    expect(deps.recordOutboundMessage).toHaveBeenLastCalledWith('u-1', expect.objectContaining({ kind: 'proposal', actionId: ACTION_ID }), 'wamid.out.2', now)
  })

  it('stops at the hourly limit without calling the model', async () => {
    const deps = makeDeps({ checkRateLimit: vi.fn<ProcessDeps['checkRateLimit']>().mockResolvedValue({ allowed: false, retryAfterSeconds: 60 }) })
    await processIncomingMessage(textMessage, deps)
    expect(deps.runWhatsAppTurn).not.toHaveBeenCalled()
    expect(sentBodies(deps)).toEqual([{ kind: 'text', to: PHONE, body: RATE_LIMIT_REPLY }])
  })
})

describe('processIncomingMessage — buttons', () => {
  const press = (decision: 'confirm' | 'reject'): IncomingMessage => ({ ...base, kind: 'button', decision, actionId: ACTION_ID })

  it('confirms through the execution code, without the model', async () => {
    const deps = makeDeps()
    await processIncomingMessage(press('confirm'), deps)

    expect(deps.confirmPendingAction).toHaveBeenCalledWith('u-1', ACTION_ID)
    expect(deps.runWhatsAppTurn).not.toHaveBeenCalled()
    expect(sentBodies(deps)).toEqual([{ kind: 'text', to: PHONE, body: 'התאריכים נחסמו.' }])
    expect(deps.recordOutboundMessage).toHaveBeenCalledWith('u-1', { kind: 'outcome', text: 'התאריכים נחסמו.', actionId: ACTION_ID }, 'wamid.out.1', now)
  })

  it('rejects through the execution code', async () => {
    const deps = makeDeps()
    await processIncomingMessage(press('reject'), deps)
    expect(deps.rejectPendingAction).toHaveBeenCalledWith('u-1', ACTION_ID)
    expect(deps.confirmPendingAction).not.toHaveBeenCalled()
  })
})

describe('processIncomingMessage — guards', () => {
  it('answers an unidentified sender without storing anything or calling the model', async () => {
    const deps = makeDeps({ identifySender: vi.fn<ProcessDeps['identifySender']>().mockResolvedValue({ ok: false, code: 'ambiguous' }) })
    await processIncomingMessage(textMessage, deps)

    expect(sentBodies(deps)).toEqual([{ kind: 'text', to: PHONE, body: IDENTITY_REPLIES.ambiguous }])
    expect(deps.recordInboundMessage).not.toHaveBeenCalled()
    expect(deps.recordOutboundMessage).not.toHaveBeenCalled()
    expect(deps.runWhatsAppTurn).not.toHaveBeenCalled()
  })

  it('ignores a Meta retry of a message it already handled', async () => {
    const deps = makeDeps({ recordInboundMessage: vi.fn<ProcessDeps['recordInboundMessage']>().mockResolvedValue('duplicate') })
    await processIncomingMessage({ ...base, kind: 'button', decision: 'confirm', actionId: ACTION_ID }, deps)
    expect(deps.send).not.toHaveBeenCalled()
    expect(deps.confirmPendingAction).not.toHaveBeenCalled()
  })

  it('explains an unavailable account, e.g. a demo user', async () => {
    const deps = makeDeps({ loadAssistantContext: vi.fn<ProcessDeps['loadAssistantContext']>().mockResolvedValue({ ok: false, code: 'demo_account' }) })
    await processIncomingMessage(textMessage, deps)
    expect(sentBodies(deps)).toEqual([{ kind: 'text', to: PHONE, body: CONTEXT_REPLIES.demo_account }])
    expect(deps.runWhatsAppTurn).not.toHaveBeenCalled()
  })

  it('asks for text when the owner sends a voice note', async () => {
    const deps = makeDeps()
    await processIncomingMessage({ ...base, kind: 'unsupported', type: 'audio' }, deps)
    expect(sentBodies(deps)).toEqual([{ kind: 'text', to: PHONE, body: UNSUPPORTED_REPLY }])
  })

  it('turns an unexpected failure into a short reply instead of throwing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const deps = makeDeps({ runWhatsAppTurn: vi.fn<ProcessDeps['runWhatsAppTurn']>().mockRejectedValue(new Error('model down')) })
    await expect(processIncomingMessage(textMessage, deps)).resolves.toBeUndefined()
    expect(sentBodies(deps).at(-1)).toEqual({ kind: 'text', to: PHONE, body: GENERIC_ERROR_REPLY })
  })

  it('does not store a reply that Meta refused to deliver', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const deps = makeDeps({ send: vi.fn<ProcessDeps['send']>().mockResolvedValue({ ok: false, kind: 'http', status: 400, message: 'not allowed' }) })
    await processIncomingMessage(textMessage, deps)
    expect(deps.recordOutboundMessage).not.toHaveBeenCalled()
  })
})
