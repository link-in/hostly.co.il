import { randomUUID } from 'node:crypto'

export const SIMULATOR_PHONE_NUMBER_ID = '100000000000000'

export type SimulatedInput = { kind: 'text'; text: string } | { kind: 'button'; id: string; title: string }

/** A webhook body shaped exactly like Meta's, so the simulator exercises the real parsing path. */
export function buildSimulatedWebhook(
  phoneE164: string,
  input: SimulatedInput,
  phoneNumberId: string = SIMULATOR_PHONE_NUMBER_ID,
  now: Date = new Date(),
): Record<string, unknown> {
  const from = phoneE164.replace(/^\+/, '')
  const message =
    input.kind === 'text'
      ? { type: 'text', text: { body: input.text } }
      : { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: input.id, title: input.title } } }

  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'SIMULATOR_WABA',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '15550000000', phone_number_id: phoneNumberId },
              contacts: [{ wa_id: from, profile: { name: 'סימולטור' } }],
              messages: [{ from, id: `wamid.sim.${randomUUID()}`, timestamp: String(Math.floor(now.getTime() / 1000)), ...message }],
            },
          },
        ],
      },
    ],
  }
}
