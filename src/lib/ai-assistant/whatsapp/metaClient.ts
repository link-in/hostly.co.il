import { z } from 'zod'
import type { WhatsAppConfig } from './config'
import { buildMetaPayload, type OutgoingMessage } from './outgoingMessages'

const GRAPH_API_BASE = 'https://graph.facebook.com'
const SEND_TIMEOUT_MS = 10_000

export type SendFailureKind = 'not_configured' | 'invalid_message' | 'network' | 'http' | 'invalid_response'

export type SendResult =
  | { ok: true; messageId: string }
  | { ok: false; kind: SendFailureKind; message: string; status?: number }

const sendResponseSchema = z.object({ messages: z.array(z.object({ id: z.string().min(1) })).min(1) })
const errorResponseSchema = z.object({ error: z.object({ message: z.string(), code: z.number().optional() }) })

export interface MetaClientDeps {
  fetch: typeof fetch
}

const defaultDeps: MetaClientDeps = { fetch: (...args) => fetch(...args) }

export function buildSendUrl(config: Pick<WhatsAppConfig, 'graphApiVersion' | 'phoneNumberId'>): string {
  return `${GRAPH_API_BASE}/${config.graphApiVersion}/${config.phoneNumberId}/messages`
}

async function readErrorMessage(response: Response): Promise<string> {
  const parsed = errorResponseSchema.safeParse(await response.json().catch(() => null))
  return parsed.success ? parsed.data.error.message : `HTTP ${response.status}`
}

/** Sends one message through the Meta Cloud API. Never throws; the access token is never logged. */
export async function sendViaMeta(config: WhatsAppConfig, message: OutgoingMessage, deps: MetaClientDeps = defaultDeps): Promise<SendResult> {
  if (!config.accessToken || !config.phoneNumberId) {
    return { ok: false, kind: 'not_configured', message: 'WhatsApp access token or phone number id is missing' }
  }

  let payload
  try {
    payload = buildMetaPayload(message)
  } catch (err) {
    return { ok: false, kind: 'invalid_message', message: (err as Error).message }
  }

  let response: Response
  try {
    response = await deps.fetch(buildSendUrl(config), {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
  } catch (err) {
    return { ok: false, kind: 'network', message: (err as Error).message }
  }

  if (!response.ok) {
    return { ok: false, kind: 'http', status: response.status, message: await readErrorMessage(response) }
  }

  const parsed = sendResponseSchema.safeParse(await response.json().catch(() => null))
  if (!parsed.success) return { ok: false, kind: 'invalid_response', message: 'Unexpected Meta send response' }
  return { ok: true, messageId: parsed.data.messages[0].id }
}
