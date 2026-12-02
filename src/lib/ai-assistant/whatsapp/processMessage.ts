/**
 * Handles one owner message end to end. Order matters:
 *   identify sender -> dedupe (record inbound) -> load account context -> act -> reply.
 * Button presses go straight to the confirmation code and never reach the model, so the model
 * cannot approve its own proposal.
 */
import type { LanguageModel } from 'ai'
import { confirmPendingAction, rejectPendingAction } from '../actions/executeAction'
import { createAssistantModel, type AssistantConfig } from '../config'
import { loadAssistantContext, type AssistantContext } from '../context'
import { checkRateLimit, logRequest, recordUsage } from '../usage/requestLog'
import { loadRecentHistory, recordInboundMessage, recordOutboundMessage, toModelHistory, type StoredContent } from './conversationStore'
import type { WhatsAppConfig } from './config'
import type { IncomingMessage } from './incomingMessages'
import type { OutgoingMessage } from './outgoingMessages'
import {
  CONTEXT_REPLIES,
  EMPTY_ANSWER_REPLY,
  GENERIC_ERROR_REPLY,
  IDENTITY_REPLIES,
  RATE_LIMIT_REPLY,
  UNSUPPORTED_REPLY,
  proposalSummary,
} from './replies'
import { runWhatsAppTurn } from './runTurn'
import { createSender, type WhatsAppSender } from './sender'
import { identifySender } from './senderIdentity'

export interface ProcessDeps {
  assistantConfig: AssistantConfig
  send: WhatsAppSender
  createModel: () => LanguageModel
  now: () => Date
  identifySender: typeof identifySender
  recordInboundMessage: typeof recordInboundMessage
  recordOutboundMessage: typeof recordOutboundMessage
  loadAssistantContext: typeof loadAssistantContext
  loadRecentHistory: typeof loadRecentHistory
  checkRateLimit: typeof checkRateLimit
  logRequest: typeof logRequest
  recordUsage: typeof recordUsage
  runWhatsAppTurn: typeof runWhatsAppTurn
  confirmPendingAction: (userId: string, actionId: string) => ReturnType<typeof confirmPendingAction>
  rejectPendingAction: (userId: string, actionId: string) => ReturnType<typeof rejectPendingAction>
}

export function createProcessDeps(assistantConfig: AssistantConfig, whatsAppConfig: WhatsAppConfig): ProcessDeps {
  return {
    assistantConfig,
    send: createSender(whatsAppConfig),
    createModel: () => createAssistantModel(assistantConfig),
    now: () => new Date(),
    identifySender,
    recordInboundMessage,
    recordOutboundMessage,
    loadAssistantContext,
    loadRecentHistory,
    checkRateLimit,
    logRequest,
    recordUsage,
    runWhatsAppTurn,
    confirmPendingAction: (userId, actionId) => confirmPendingAction(userId, actionId),
    rejectPendingAction: (userId, actionId) => rejectPendingAction(userId, actionId),
  }
}

/** Sends one message and, for known users, stores it in the history. A failed send is logged, not thrown. */
async function deliver(deps: ProcessDeps, userId: string | null, outgoing: OutgoingMessage, stored: StoredContent): Promise<void> {
  const sent = await deps.send(outgoing)
  if (!sent.ok) {
    console.error('[ai-assistant/whatsapp] Send failed', { userId, kind: sent.kind, status: sent.status, message: sent.message })
    return
  }
  if (userId) await deps.recordOutboundMessage(userId, stored, sent.messageId, deps.now())
}

function sendText(deps: ProcessDeps, userId: string | null, to: string, text: string, kind: StoredContent['kind'] = 'text') {
  return deliver(deps, userId, { kind: 'text', to, body: text }, { kind, text })
}

async function handleButton(deps: ProcessDeps, userId: string, message: Extract<IncomingMessage, { kind: 'button' }>) {
  const resolve = message.decision === 'confirm' ? deps.confirmPendingAction : deps.rejectPendingAction
  const outcome = await resolve(userId, message.actionId)
  await deliver(deps, userId, { kind: 'text', to: message.fromE164, body: outcome.message }, { kind: 'outcome', text: outcome.message, actionId: message.actionId })
}

async function handleText(deps: ProcessDeps, context: AssistantContext, message: Extract<IncomingMessage, { kind: 'text' }>) {
  const { userId } = context
  const rate = await deps.checkRateLimit(userId, deps.assistantConfig.rateLimitPerHour, deps.now())
  if (!rate.allowed) return sendText(deps, userId, message.fromE164, RATE_LIMIT_REPLY)

  const requestId = await deps.logRequest(userId, 'whatsapp', deps.assistantConfig.modelId)
  const history = toModelHistory(await deps.loadRecentHistory(userId, deps.now()))
  const turn = await deps.runWhatsAppTurn({
    context,
    messages: history,
    model: deps.createModel(),
    now: deps.now(),
    onUsage: (usage) => deps.recordUsage(requestId, usage),
  })

  if (turn.text) await sendText(deps, userId, message.fromE164, turn.text)
  for (const proposal of turn.proposals) {
    const body = proposalSummary(proposal.action)
    await deliver(
      deps,
      userId,
      { kind: 'confirm_buttons', to: message.fromE164, body, actionId: proposal.actionId },
      { kind: 'proposal', text: body, actionId: proposal.actionId },
    )
  }
  if (!turn.text && turn.proposals.length === 0) await sendText(deps, userId, message.fromE164, EMPTY_ANSWER_REPLY)
}

async function route(deps: ProcessDeps, message: IncomingMessage): Promise<void> {
  const identity = await deps.identifySender(message.fromE164, message.profileName)
  if (!identity.ok) return sendText(deps, null, message.fromE164, IDENTITY_REPLIES[identity.code])

  if ((await deps.recordInboundMessage(identity.userId, message, deps.now())) === 'duplicate') return

  const loaded = await deps.loadAssistantContext(identity.userId, 'whatsapp')
  if (!loaded.ok) return sendText(deps, identity.userId, message.fromE164, CONTEXT_REPLIES[loaded.code])

  switch (message.kind) {
    case 'unsupported':
      return sendText(deps, identity.userId, message.fromE164, UNSUPPORTED_REPLY)
    case 'button':
      return handleButton(deps, identity.userId, message)
    case 'text':
      return handleText(deps, loaded.context, message)
  }
}

/** Never throws: the webhook has already been acknowledged, so failures become a short reply and a log line. */
export async function processIncomingMessage(message: IncomingMessage, deps: ProcessDeps): Promise<void> {
  try {
    await route(deps, message)
  } catch (err) {
    console.error('[ai-assistant/whatsapp] Failed to process message', { messageId: message.messageId, err })
    await deps.send({ kind: 'text', to: message.fromE164, body: GENERIC_ERROR_REPLY }).catch(() => undefined)
  }
}
