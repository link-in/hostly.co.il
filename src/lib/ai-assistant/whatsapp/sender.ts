import { randomUUID } from 'node:crypto'
import { buildButtonId } from './buttonIds'
import type { WhatsAppConfig } from './config'
import { sendViaMeta, type SendResult } from './metaClient'
import { CONFIRM_BUTTON_TITLE, REJECT_BUTTON_TITLE, type OutgoingMessage } from './outgoingMessages'
import { appendSimulatorEntry } from './simulator/outbox'

export type WhatsAppSender = (message: OutgoingMessage) => Promise<SendResult>

/** Shows the message on the simulator's phone screen instead of sending it. */
export const simulatorSender: WhatsAppSender = async (message) => {
  const buttons =
    message.kind === 'confirm_buttons'
      ? [
          { id: buildButtonId('confirm', message.actionId), title: CONFIRM_BUTTON_TITLE },
          { id: buildButtonId('reject', message.actionId), title: REJECT_BUTTON_TITLE },
        ]
      : []
  appendSimulatorEntry(message.to, { direction: 'out', text: message.body, buttons })
  return { ok: true, messageId: `wamid.sim.${randomUUID()}` }
}

export function createSender(config: WhatsAppConfig): WhatsAppSender {
  return config.transport === 'simulator' ? simulatorSender : (message) => sendViaMeta(config, message)
}
