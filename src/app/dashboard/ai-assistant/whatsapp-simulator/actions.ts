'use server'

import { headers } from 'next/headers'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth/authOptions'
import { MAX_USER_MESSAGE_CHARS } from '@/lib/ai-assistant/limits'
import { parseButtonId } from '@/lib/ai-assistant/whatsapp/buttonIds'
import { getSimulatorConfig } from '@/lib/ai-assistant/whatsapp/simulator/availability'
import { appendSimulatorEntry, clearSimulatorThread, readSimulatorThread, type SimulatorEntry } from '@/lib/ai-assistant/whatsapp/simulator/outbox'
import { SIMULATOR_PHONE_NUMBER_ID, buildSimulatedWebhook, type SimulatedInput } from '@/lib/ai-assistant/whatsapp/simulator/webhookPayload'
import { signPayload } from '@/lib/ai-assistant/whatsapp/webhookSecurity'
import { normalizePhoneNumber } from '@/lib/utils/phoneFormatter'

export type SimulatorResult = { ok: true; thread: SimulatorEntry[] } | { ok: false; error: string }

const phoneSchema = z
  .string()
  .trim()
  .min(1)
  .transform((value) => normalizePhoneNumber(value))
  .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, 'מספר טלפון לא תקין'))
const textSchema = z.string().trim().min(1, 'ההודעה ריקה').max(MAX_USER_MESSAGE_CHARS, 'ההודעה ארוכה מדי')
const buttonSchema = z.object({ id: z.string().refine((id) => parseButtonId(id) !== null), title: z.string().trim().min(1).max(20) })

const UNAVAILABLE = 'הסימולטור זמין רק בסביבת פיתוח, כש־WHATSAPP_ASSISTANT_TRANSPORT=simulator.'

async function requireSession(): Promise<string | null> {
  const session = await getServerSession(authOptions)
  return session?.user?.id ?? null
}

async function webhookUrl(): Promise<string> {
  const requestHeaders = await headers()
  const host = requestHeaders.get('host') ?? 'localhost:3000'
  const protocol = requestHeaders.get('x-forwarded-proto') ?? 'http'
  return `${protocol}://${host}/api/whatsapp-webhook`
}

/** Posts a signed, Meta-shaped webhook to our own endpoint, exactly as Meta would. */
async function deliverToWebhook(phone: string, input: SimulatedInput): Promise<SimulatorResult> {
  const config = getSimulatorConfig()
  if (!config?.appSecret) return { ok: false, error: UNAVAILABLE }
  if (!(await requireSession())) return { ok: false, error: 'יש להתחבר מחדש.' }

  appendSimulatorEntry(phone, { direction: 'in', text: input.kind === 'text' ? input.text : `[${input.title}]` })
  const body = JSON.stringify(buildSimulatedWebhook(phone, input, config.phoneNumberId ?? SIMULATOR_PHONE_NUMBER_ID))
  const response = await fetch(await webhookUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signPayload(body, config.appSecret) },
    body,
  })
  if (!response.ok) return { ok: false, error: `נקודת הקצה החזירה ${response.status}` }
  return { ok: true, thread: readSimulatorThread(phone) }
}

export async function sendSimulatorText(rawPhone: string, rawText: string): Promise<SimulatorResult> {
  const phone = phoneSchema.safeParse(rawPhone)
  const text = textSchema.safeParse(rawText)
  if (!phone.success) return { ok: false, error: phone.error.issues[0].message }
  if (!text.success) return { ok: false, error: text.error.issues[0].message }
  return deliverToWebhook(phone.data, { kind: 'text', text: text.data })
}

export async function pressSimulatorButton(rawPhone: string, button: { id: string; title: string }): Promise<SimulatorResult> {
  const phone = phoneSchema.safeParse(rawPhone)
  const parsed = buttonSchema.safeParse(button)
  if (!phone.success || !parsed.success) return { ok: false, error: 'כפתור לא תקין' }
  return deliverToWebhook(phone.data, { kind: 'button', ...parsed.data })
}

export async function readSimulator(rawPhone: string): Promise<SimulatorResult> {
  if (!getSimulatorConfig()) return { ok: false, error: UNAVAILABLE }
  if (!(await requireSession())) return { ok: false, error: 'יש להתחבר מחדש.' }
  const phone = phoneSchema.safeParse(rawPhone)
  if (!phone.success) return { ok: false, error: phone.error.issues[0].message }
  return { ok: true, thread: readSimulatorThread(phone.data) }
}

/** Clears only the simulated phone screen; the assistant's server-side memory keeps its 24h window. */
export async function resetSimulator(rawPhone: string): Promise<SimulatorResult> {
  if (!getSimulatorConfig()) return { ok: false, error: UNAVAILABLE }
  if (!(await requireSession())) return { ok: false, error: 'יש להתחבר מחדש.' }
  const phone = phoneSchema.safeParse(rawPhone)
  if (!phone.success) return { ok: false, error: phone.error.issues[0].message }
  clearSimulatorThread(phone.data)
  return { ok: true, thread: [] }
}
