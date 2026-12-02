import { z } from 'zod'
import { buildButtonId } from './buttonIds'

/** Meta Cloud API limits for the message kinds the assistant sends. */
export const MAX_TEXT_BODY = 4096
export const MAX_INTERACTIVE_BODY = 1024

export const CONFIRM_BUTTON_TITLE = 'אשר'
export const REJECT_BUTTON_TITLE = 'בטל'

const e164Schema = z.string().regex(/^\+[1-9]\d{7,14}$/)

export type OutgoingMessage =
  | { kind: 'text'; to: string; body: string }
  | { kind: 'confirm_buttons'; to: string; body: string; actionId: string }

export type MetaMessagePayload = Record<string, unknown> & { messaging_product: 'whatsapp'; to: string }

/** Cuts at the limit and marks the cut, so an over-long reply is still delivered. */
export function fitText(text: string, max: number): string {
  const trimmed = text.trim()
  const chars = Array.from(trimmed)
  return chars.length <= max ? trimmed : `${chars.slice(0, max - 1).join('')}…`
}

/** Meta addresses recipients as digits only. */
export function toMetaRecipient(phoneE164: string): string {
  if (!e164Schema.safeParse(phoneE164).success) throw new Error('Recipient must be an E.164 phone number')
  return phoneE164.slice(1)
}

export function buildMetaPayload(message: OutgoingMessage): MetaMessagePayload {
  const to = toMetaRecipient(message.to)

  if (message.kind === 'text') {
    return { messaging_product: 'whatsapp', to, type: 'text', text: { body: fitText(message.body, MAX_TEXT_BODY) } }
  }

  return {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: fitText(message.body, MAX_INTERACTIVE_BODY) },
      action: {
        buttons: [
          { type: 'reply', reply: { id: buildButtonId('confirm', message.actionId), title: CONFIRM_BUTTON_TITLE } },
          { type: 'reply', reply: { id: buildButtonId('reject', message.actionId), title: REJECT_BUTTON_TITLE } },
        ],
      },
    },
  }
}
