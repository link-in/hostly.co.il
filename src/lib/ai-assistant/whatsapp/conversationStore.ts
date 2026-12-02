/**
 * Server-side WhatsApp conversation history. Unlike the web chat, the client sends no history,
 * so this table is both the model's memory and the dedupe guard against Meta webhook retries.
 */
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { ModelMessage } from 'ai'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { MAX_USER_MESSAGE_CHARS } from '../limits'
import type { IncomingMessage } from './incomingMessages'

const TABLE = 'whatsapp_messages'
const UNIQUE_VIOLATION = '23505'

/** WhatsApp only lets a business reply freely for 24h after the owner's last message; older turns are stale anyway. */
export const HISTORY_WINDOW_MS = 24 * 60 * 60 * 1000
export const MAX_HISTORY_ROWS = 20

const storedContentSchema = z.object({
  kind: z.enum(['text', 'button', 'unsupported', 'proposal', 'outcome']),
  text: z.string(),
  actionId: z.string().optional(),
})
export type StoredContent = z.infer<typeof storedContentSchema>

export interface HistoryRow {
  direction: 'inbound' | 'outbound'
  content: unknown
  created_at: string
}

const BUTTON_LABEL = { confirm: 'אשר', reject: 'בטל' } as const

export function inboundContent(message: IncomingMessage): StoredContent {
  switch (message.kind) {
    case 'text':
      return { kind: 'text', text: message.text }
    case 'button':
      return { kind: 'button', text: `לחצתי על ״${BUTTON_LABEL[message.decision]}״`, actionId: message.actionId }
    case 'unsupported':
      return { kind: 'unsupported', text: '' }
  }
}

/** Stores an owner message once. A repeat of the same Meta message id reports `duplicate` and must not be processed again. */
export async function recordInboundMessage(
  userId: string,
  message: IncomingMessage,
  now: Date = new Date(),
): Promise<'recorded' | 'duplicate'> {
  const { error } = await createServiceRoleClient()
    .from(TABLE)
    .insert({
      id: randomUUID(),
      user_id: userId,
      wa_message_id: message.messageId,
      direction: 'inbound',
      role: 'user',
      content: inboundContent(message),
      created_at: now.toISOString(),
    })
  if (error?.code === UNIQUE_VIOLATION) return 'duplicate'
  if (error) throw new Error(`Failed to record inbound WhatsApp message: ${error.message}`)
  return 'recorded'
}

export async function recordOutboundMessage(
  userId: string,
  content: StoredContent,
  waMessageId: string | null,
  now: Date = new Date(),
): Promise<void> {
  const { error } = await createServiceRoleClient()
    .from(TABLE)
    .insert({
      id: randomUUID(),
      user_id: userId,
      wa_message_id: waMessageId,
      direction: 'outbound',
      role: 'assistant',
      content: storedContentSchema.parse(content),
      created_at: now.toISOString(),
    })
  if (error) throw new Error(`Failed to record outbound WhatsApp message: ${error.message}`)
}

/** The latest rows inside the history window, oldest first. */
export async function loadRecentHistory(userId: string, now: Date = new Date()): Promise<HistoryRow[]> {
  const { data, error } = await createServiceRoleClient()
    .from(TABLE)
    .select('direction, content, created_at')
    .eq('user_id', userId)
    .gte('created_at', new Date(now.getTime() - HISTORY_WINDOW_MS).toISOString())
    .order('created_at', { ascending: false })
    .limit(MAX_HISTORY_ROWS)
  if (error) throw new Error(`Failed to load WhatsApp history: ${error.message}`)
  return ((data ?? []) as HistoryRow[]).reverse()
}

/**
 * Turns stored rows into model messages: drops unreadable and empty rows, merges consecutive turns
 * of the same role, and starts at the first owner message so the model never opens on its own reply.
 */
export function toModelHistory(rows: HistoryRow[]): ModelMessage[] {
  const messages: { role: 'user' | 'assistant'; content: string }[] = []

  for (const row of rows) {
    const content = storedContentSchema.safeParse(row.content)
    if (!content.success || !content.data.text.trim()) continue
    const role = row.direction === 'inbound' ? 'user' : 'assistant'
    const text = role === 'user' ? content.data.text.slice(0, MAX_USER_MESSAGE_CHARS) : content.data.text

    const last = messages.at(-1)
    if (last?.role === role) last.content = `${last.content}\n\n${text}`
    else if (messages.length > 0 || role === 'user') messages.push({ role, content: text })
  }
  return messages
}
