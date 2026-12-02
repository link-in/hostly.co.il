import { vi, describe, it, expect, beforeEach } from 'vitest'
import { createFakeSupabaseClient, type FakeSupabaseClient } from '@/__tests__/helpers/fakeSupabase'
import { MAX_USER_MESSAGE_CHARS } from '../limits'
import {
  HISTORY_WINDOW_MS,
  MAX_HISTORY_ROWS,
  inboundContent,
  loadRecentHistory,
  recordInboundMessage,
  recordOutboundMessage,
  toModelHistory,
  type HistoryRow,
} from './conversationStore'
import type { IncomingMessage } from './incomingMessages'

let fakeClient: FakeSupabaseClient
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient }))

const ACTION_ID = '7d2c9a8e-4f1b-4c3d-9e6a-1b2c3d4e5f60'
const now = new Date('2026-10-22T18:00:00.000Z')
const base = { messageId: 'wamid.1', fromE164: '+972501234567', receivedAt: now, profileName: null }
const textMessage: IncomingMessage = { ...base, kind: 'text', text: 'מה פנוי מחר?' }

beforeEach(() => {
  fakeClient = createFakeSupabaseClient({ whatsapp_messages: [] })
})

describe('inboundContent', () => {
  it('describes a button press in words the model can follow', () => {
    expect(inboundContent({ ...base, kind: 'button', decision: 'confirm', actionId: ACTION_ID })).toEqual({
      kind: 'button',
      text: 'לחצתי על ״אשר״',
      actionId: ACTION_ID,
    })
  })

  it('stores unsupported messages with no text', () => {
    expect(inboundContent({ ...base, kind: 'unsupported', type: 'audio' })).toEqual({ kind: 'unsupported', text: '' })
  })
})

describe('recordInboundMessage', () => {
  it('stores the message under its Meta id', async () => {
    expect(await recordInboundMessage('u-1', textMessage, now)).toBe('recorded')
    expect(fakeClient.__table('whatsapp_messages')[0]).toMatchObject({
      user_id: 'u-1',
      wa_message_id: 'wamid.1',
      direction: 'inbound',
      role: 'user',
      content: { kind: 'text', text: 'מה פנוי מחר?' },
    })
  })

  it('reports a Meta retry of the same message as a duplicate', async () => {
    const client = createFakeSupabaseClient({ whatsapp_messages: [] })
    fakeClient = {
      ...client,
      from: (table: string) =>
        Object.assign(client.from(table), {
          insert: () => ({ then: (resolve: (value: unknown) => void) => resolve({ error: { code: '23505', message: 'duplicate' } }) }),
        }),
    } as FakeSupabaseClient

    expect(await recordInboundMessage('u-1', textMessage, now)).toBe('duplicate')
  })
})

describe('recordOutboundMessage', () => {
  it('stores an assistant reply with the id Meta assigned', async () => {
    await recordOutboundMessage('u-1', { kind: 'proposal', text: 'לחסום?', actionId: ACTION_ID }, 'wamid.out', now)
    expect(fakeClient.__table('whatsapp_messages')[0]).toMatchObject({
      direction: 'outbound',
      role: 'assistant',
      wa_message_id: 'wamid.out',
      content: { kind: 'proposal', actionId: ACTION_ID },
    })
  })
})

describe('loadRecentHistory', () => {
  const row = (userId: string, minutesAgo: number, text: string) => ({
    user_id: userId,
    direction: 'inbound',
    content: { kind: 'text', text },
    created_at: new Date(now.getTime() - minutesAgo * 60_000).toISOString(),
  })

  it('returns only this user’s rows inside the window, oldest first', async () => {
    fakeClient.__table('whatsapp_messages').push(
      row('u-1', 5, 'חדש'),
      row('u-1', 60, 'ישן יותר'),
      row('u-2', 1, 'של מישהו אחר'),
      row('u-1', HISTORY_WINDOW_MS / 60_000 + 1, 'מחוץ לחלון'),
    )
    const history = await loadRecentHistory('u-1', now)
    expect(history.map((r) => (r.content as { text: string }).text)).toEqual(['ישן יותר', 'חדש'])
  })

  it('keeps only the most recent rows', async () => {
    for (let i = 0; i < MAX_HISTORY_ROWS + 5; i += 1) fakeClient.__table('whatsapp_messages').push(row('u-1', i, `הודעה ${i}`))
    const history = await loadRecentHistory('u-1', now)
    expect(history).toHaveLength(MAX_HISTORY_ROWS)
    expect((history.at(-1)!.content as { text: string }).text).toBe('הודעה 0')
  })
})

describe('toModelHistory', () => {
  const at = '2026-10-22T17:00:00.000Z'
  const inbound = (text: string, kind = 'text'): HistoryRow => ({ direction: 'inbound', content: { kind, text }, created_at: at })
  const outbound = (text: string, kind = 'text'): HistoryRow => ({ direction: 'outbound', content: { kind, text }, created_at: at })

  it('maps owner and assistant turns to user and assistant messages', () => {
    expect(toModelHistory([inbound('מה פנוי?'), outbound('הכול פנוי.')])).toEqual([
      { role: 'user', content: 'מה פנוי?' },
      { role: 'assistant', content: 'הכול פנוי.' },
    ])
  })

  it('merges consecutive turns of the same role', () => {
    expect(toModelHistory([inbound('שלום'), inbound('מה פנוי?'), outbound('א'), outbound('ב')])).toEqual([
      { role: 'user', content: 'שלום\n\nמה פנוי?' },
      { role: 'assistant', content: 'א\n\nב' },
    ])
  })

  it('never starts on an assistant turn', () => {
    expect(toModelHistory([outbound('ישן'), inbound('שלום')])).toEqual([{ role: 'user', content: 'שלום' }])
  })

  it('drops empty and malformed rows', () => {
    const malformed: HistoryRow = { direction: 'inbound', content: { kind: 'weird' }, created_at: at }
    expect(toModelHistory([inbound('', 'unsupported'), malformed, inbound('שלום')])).toEqual([{ role: 'user', content: 'שלום' }])
  })

  it('caps owner text at the web chat limit', () => {
    const [message] = toModelHistory([inbound('א'.repeat(MAX_USER_MESSAGE_CHARS + 100))])
    expect(message.content).toHaveLength(MAX_USER_MESSAGE_CHARS)
  })
})
