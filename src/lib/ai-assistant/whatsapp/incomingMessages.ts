import { z } from 'zod'
import { parseButtonId, type ButtonDecision } from './buttonIds'

interface IncomingBase {
  messageId: string
  fromE164: string
  receivedAt: Date
  profileName: string | null
}

export type IncomingMessage =
  | (IncomingBase & { kind: 'text'; text: string })
  | (IncomingBase & { kind: 'button'; decision: ButtonDecision; actionId: string })
  /** Anything else the owner sent (voice, image, a stale button…): answered with a short "text only" reply. */
  | (IncomingBase & { kind: 'unsupported'; type: string })

const rawMessageSchema = z.object({
  id: z.string().min(1),
  from: z.string().regex(/^[1-9]\d{7,14}$/),
  timestamp: z.string().regex(/^\d+$/),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  interactive: z
    .object({
      type: z.string(),
      button_reply: z.object({ id: z.string(), title: z.string() }).optional(),
    })
    .optional(),
})

const changeValueSchema = z.object({
  metadata: z.object({ phone_number_id: z.string() }),
  contacts: z.array(z.object({ wa_id: z.string(), profile: z.object({ name: z.string() }).optional() })).optional(),
  messages: z.array(z.unknown()).optional(),
})

const webhookSchema = z.object({
  object: z.literal('whatsapp_business_account'),
  entry: z.array(
    z.object({
      changes: z.array(z.object({ field: z.string(), value: z.unknown() })),
    }),
  ),
})

type RawMessage = z.infer<typeof rawMessageSchema>

function toIncomingMessage(raw: RawMessage, profileName: string | null): IncomingMessage {
  const base: IncomingBase = {
    messageId: raw.id,
    fromE164: `+${raw.from}`,
    receivedAt: new Date(Number(raw.timestamp) * 1000),
    profileName,
  }

  if (raw.type === 'text' && raw.text?.body.trim()) return { ...base, kind: 'text', text: raw.text.body.trim() }

  const reply = raw.type === 'interactive' && raw.interactive?.type === 'button_reply' ? raw.interactive.button_reply : undefined
  const button = reply ? parseButtonId(reply.id) : null
  if (button) return { ...base, kind: 'button', ...button }

  return { ...base, kind: 'unsupported', type: raw.type }
}

/**
 * Extracts the owner messages addressed to our phone number from a verified webhook body.
 * Status updates (sent/delivered/read) and malformed entries are skipped one by one, so a single
 * bad item never drops the rest of the batch.
 */
export function parseIncomingMessages(body: unknown, phoneNumberId?: string): IncomingMessage[] {
  const webhook = webhookSchema.safeParse(body)
  if (!webhook.success) return []

  const changes = webhook.data.entry.flatMap((entry) => entry.changes).filter((change) => change.field === 'messages')
  return changes.flatMap((change) => {
    const value = changeValueSchema.safeParse(change.value)
    if (!value.success) return []
    if (phoneNumberId && value.data.metadata.phone_number_id !== phoneNumberId) return []

    const names = new Map((value.data.contacts ?? []).map((contact) => [contact.wa_id, contact.profile?.name ?? null]))
    return (value.data.messages ?? []).flatMap((item) => {
      const raw = rawMessageSchema.safeParse(item)
      return raw.success ? [toIncomingMessage(raw.data, names.get(raw.data.from) ?? null)] : []
    })
  })
}
