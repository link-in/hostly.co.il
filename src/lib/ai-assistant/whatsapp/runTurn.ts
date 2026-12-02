import { z } from 'zod'
import type { LanguageModel, LanguageModelUsage, ModelMessage } from 'ai'
import { proposedActionSchema, type ProposedAction } from '../actions/types'
import type { AssistantContext } from '../context'
import { runAssistant } from '../runAssistant'

/** Leaves headroom under the webhook function's time limit for sending the reply. */
export const TURN_TIMEOUT_MS = 45_000

export interface Proposal {
  actionId: string
  action: ProposedAction
}

export interface TurnResult {
  text: string
  proposals: Proposal[]
}

const proposalOutputSchema = z.object({
  ok: z.literal(true),
  status: z.literal('awaiting_confirmation'),
  actionId: z.uuid(),
  action: proposedActionSchema,
})

interface StepLike {
  text: string
  toolResults: readonly { output?: unknown }[]
}

/** Proposals come from tool outputs, not from model text, so a model can't invent a button for an action that doesn't exist. */
export function extractProposals(steps: readonly StepLike[]): Proposal[] {
  return steps.flatMap((step) =>
    step.toolResults.flatMap((result) => {
      const parsed = proposalOutputSchema.safeParse(result.output)
      return parsed.success ? [{ actionId: parsed.data.actionId, action: parsed.data.action }] : []
    }),
  )
}

/** The final answer, or every step's text when the model spoke before a tool call and then stopped. */
export function extractAnswer(finalText: string, steps: readonly StepLike[]): string {
  if (finalText.trim()) return finalText.trim()
  return steps
    .map((step) => step.text.trim())
    .filter(Boolean)
    .join('\n\n')
}

export interface RunTurnOptions {
  context: AssistantContext
  messages: ModelMessage[]
  model: LanguageModel
  now?: Date
  onUsage?: (usage: LanguageModelUsage) => void | Promise<void>
}

/** Runs one assistant turn to completion: WhatsApp needs the whole answer before it can send anything. */
export async function runWhatsAppTurn({ context, messages, model, now, onUsage }: RunTurnOptions): Promise<TurnResult> {
  const result = runAssistant({ context, messages, model, now, onUsage, abortSignal: AbortSignal.timeout(TURN_TIMEOUT_MS) })
  await result.consumeStream()
  const [text, steps] = await Promise.all([result.text, result.steps])
  return { text: extractAnswer(text, steps), proposals: extractProposals(steps) }
}
