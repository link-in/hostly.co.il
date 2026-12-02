import { z } from 'zod'

export type ButtonDecision = 'confirm' | 'reject'

const buttonIdSchema = z.string().regex(/^(confirm|reject):[0-9a-f-]{36}$/i)

/** Button reply ids carry the decision and the pending action id, e.g. "confirm:<uuid>". */
export function buildButtonId(decision: ButtonDecision, actionId: string): string {
  return `${decision}:${actionId}`
}

export function parseButtonId(id: string): { decision: ButtonDecision; actionId: string } | null {
  if (!buttonIdSchema.safeParse(id).success) return null
  const [decision, actionId] = id.split(':') as [ButtonDecision, string]
  const uuid = z.uuid().safeParse(actionId)
  return uuid.success ? { decision, actionId: uuid.data } : null
}
