import { describe, it, expect } from 'vitest'
import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import type { AssistantContext } from '../context'
import { extractAnswer, extractProposals, runWhatsAppTurn } from './runTurn'

const ACTION_ID = '7d2c9a8e-4f1b-4c3d-9e6a-1b2c3d4e5f60'
const action = {
  actionType: 'block_dates',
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
const proposalOutput = { ok: true, status: 'awaiting_confirmation', actionId: ACTION_ID, expiresAt: 'x', action, instructions: 'x' }

describe('extractProposals', () => {
  it('returns every confirmed-shape proposal across steps', () => {
    const steps = [
      { text: '', toolResults: [{ output: { ok: true, properties: [] } }] },
      { text: '', toolResults: [{ output: proposalOutput }] },
    ]
    expect(extractProposals(steps)).toEqual([{ actionId: ACTION_ID, action }])
  })

  it.each([
    { ...proposalOutput, ok: false },
    { ...proposalOutput, status: 'executed' },
    { ...proposalOutput, actionId: 'not-a-uuid' },
    { ...proposalOutput, action: { actionType: 'delete_everything', payload: {} } },
    undefined,
  ])('ignores outputs that are not a valid proposal: %j', (output) => {
    expect(extractProposals([{ text: '', toolResults: [{ output }] }])).toEqual([])
  })
})

describe('extractAnswer', () => {
  it('prefers the final text', () => {
    expect(extractAnswer('  סיכום  ', [{ text: 'מתחיל לבדוק', toolResults: [] }])).toBe('סיכום')
  })

  it('falls back to the text of earlier steps', () => {
    expect(extractAnswer('', [{ text: 'בודק', toolResults: [] }, { text: ' ', toolResults: [] }, { text: 'מוכן', toolResults: [] }])).toBe(
      'בודק\n\nמוכן',
    )
  })
})

describe('runWhatsAppTurn', () => {
  const context: AssistantContext = {
    userId: 'user-1',
    displayName: 'צור',
    channel: 'whatsapp',
    properties: [{ propertyId: 306559, rooms: [{ roomId: 638851, name: 'חדר 1' }] }],
  }
  const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }
  type StreamPart = Parameters<typeof simulateReadableStream>[0]['chunks'][number]
  const streamOf = (chunks: StreamPart[]) => ({ stream: simulateReadableStream({ chunks, chunkDelayInMs: null, initialDelayInMs: null }) })

  it('runs the whole turn, including tool steps, and returns the final answer', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        streamOf([
          { type: 'stream-start', warnings: [] },
          { type: 'tool-call', toolCallId: 'call-1', toolName: 'list_properties', input: '{}' },
          { type: 'finish', finishReason: { unified: 'tool-calls', raw: undefined }, usage },
        ]),
        streamOf([
          { type: 'stream-start', warnings: [] },
          { type: 'text-start', id: 't1' },
          { type: 'text-delta', id: 't1', delta: 'יש לך חדר אחד.' },
          { type: 'text-end', id: 't1' },
          { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage },
        ]),
      ] as never,
    })

    const result = await runWhatsAppTurn({ context, messages: [{ role: 'user', content: 'אילו חדרים?' }], model })

    expect(result).toEqual({ text: 'יש לך חדר אחד.', proposals: [] })
    expect(JSON.stringify(model.doStreamCalls[0].prompt[0])).toContain('This is WhatsApp')
  })
})
