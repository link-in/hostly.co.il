/**
 * In-memory phone screen for the local WhatsApp simulator: what the owner typed and what the
 * assistant "sent" back. Development only; lost on server restart by design.
 * Kept on globalThis because the webhook route and the simulator's server actions are bundled separately.
 */
import { randomUUID } from 'node:crypto'

export interface SimulatorButton {
  id: string
  title: string
}

export interface SimulatorEntry {
  id: string
  direction: 'in' | 'out'
  at: string
  text: string
  buttons: SimulatorButton[]
}

const MAX_ENTRIES_PER_PHONE = 200
const store = ((globalThis as { __hostlyWhatsAppSimulator?: Map<string, SimulatorEntry[]> }).__hostlyWhatsAppSimulator ??= new Map())

export function appendSimulatorEntry(
  phoneE164: string,
  entry: Omit<SimulatorEntry, 'id' | 'at' | 'buttons'> & { buttons?: SimulatorButton[] },
  now: Date = new Date(),
): SimulatorEntry {
  const saved: SimulatorEntry = { id: randomUUID(), at: now.toISOString(), buttons: [], ...entry }
  const thread = [...(store.get(phoneE164) ?? []), saved].slice(-MAX_ENTRIES_PER_PHONE)
  store.set(phoneE164, thread)
  return saved
}

export function readSimulatorThread(phoneE164: string): SimulatorEntry[] {
  return [...(store.get(phoneE164) ?? [])]
}

export function clearSimulatorThread(phoneE164: string): void {
  store.delete(phoneE164)
}
