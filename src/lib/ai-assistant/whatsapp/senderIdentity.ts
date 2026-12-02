/**
 * Maps a WhatsApp sender to a Hostly user. Meta authenticates the sender's number, so the number
 * is the identity. A known link in `whatsapp_users` wins; otherwise the number is matched against
 * the owner phone fields on `users` and linked only when exactly one user matches.
 */
import { randomUUID } from 'node:crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizePhoneNumber } from '@/lib/utils/phoneFormatter'

const LINKS_TABLE = 'whatsapp_users'
const USERS_TABLE = 'users'
const UNIQUE_VIOLATION = '23505'

export interface WhatsAppLink {
  id: string
  user_id: string
  phone_e164: string
  is_active: boolean
}

export type SenderIdentity =
  | { ok: true; userId: string; linkId: string; newlyLinked: boolean }
  | { ok: false; code: 'unknown' | 'ambiguous' | 'inactive' }

/** Owner phones were entered by hand over the years; these are the stored forms an E.164 number may appear in. */
export function phoneLookupVariants(phoneE164: string): string[] {
  const digits = phoneE164.slice(1)
  if (!phoneE164.startsWith('+972')) return [phoneE164, digits]
  const local = `0${phoneE164.slice(4)}`
  return [phoneE164, digits, local, `${local.slice(0, 3)}-${local.slice(3, 6)}-${local.slice(6)}`, `${local.slice(0, 3)}-${local.slice(3)}`]
}

export async function findWhatsAppLink(phoneE164: string): Promise<WhatsAppLink | null> {
  const { data, error } = await createServiceRoleClient()
    .from(LINKS_TABLE)
    .select('id, user_id, phone_e164, is_active')
    .eq('phone_e164', phoneE164)
    .maybeSingle()
  if (error) throw new Error(`Failed to read WhatsApp link: ${error.message}`)
  return (data as WhatsAppLink | null) ?? null
}

/** Ids of users whose primary or secondary phone is this number, compared after normalization. */
export async function findUserIdsByPhone(phoneE164: string): Promise<string[]> {
  const variants = phoneLookupVariants(phoneE164)
  const client = createServiceRoleClient()
  const columns = ['phone_number', 'secondary_phone_number'] as const

  const results = await Promise.all(
    columns.map((column) => client.from(USERS_TABLE).select(`id, ${column}`).in(column, variants)),
  )
  const ids = new Set<string>()
  results.forEach(({ data, error }, index) => {
    if (error) throw new Error(`Failed to look up users by phone: ${error.message}`)
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      const stored = row[columns[index]]
      if (typeof stored === 'string' && normalizePhoneNumber(stored) === phoneE164) ids.add(String(row.id))
    }
  })
  return [...ids]
}

/** Creates the link; when a concurrent message already created it, returns that one instead. */
export async function createWhatsAppLink(
  userId: string,
  phoneE164: string,
  displayName: string | null,
  now: Date = new Date(),
): Promise<WhatsAppLink> {
  const row = {
    id: randomUUID(),
    user_id: userId,
    phone_e164: phoneE164,
    display_name: displayName,
    is_active: true,
    verified_at: now.toISOString(),
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  }
  const { error } = await createServiceRoleClient().from(LINKS_TABLE).insert(row)

  if (error?.code === UNIQUE_VIOLATION) {
    const existing = await findWhatsAppLink(phoneE164)
    if (existing) return existing
  }
  if (error) throw new Error(`Failed to create WhatsApp link: ${error.message}`)
  return { id: row.id, user_id: row.user_id, phone_e164: row.phone_e164, is_active: row.is_active }
}

export interface IdentifyDeps {
  findWhatsAppLink: typeof findWhatsAppLink
  findUserIdsByPhone: typeof findUserIdsByPhone
  createWhatsAppLink: typeof createWhatsAppLink
}

const defaultDeps: IdentifyDeps = { findWhatsAppLink, findUserIdsByPhone, createWhatsAppLink }

export async function identifySender(
  phoneE164: string,
  profileName: string | null,
  deps: IdentifyDeps = defaultDeps,
): Promise<SenderIdentity> {
  const link = await deps.findWhatsAppLink(phoneE164)
  if (link) {
    return link.is_active ? { ok: true, userId: link.user_id, linkId: link.id, newlyLinked: false } : { ok: false, code: 'inactive' }
  }

  const userIds = await deps.findUserIdsByPhone(phoneE164)
  if (userIds.length === 0) return { ok: false, code: 'unknown' }
  if (userIds.length > 1) return { ok: false, code: 'ambiguous' }

  const created = await deps.createWhatsAppLink(userIds[0], phoneE164, profileName)
  if (!created.is_active) return { ok: false, code: 'inactive' }
  return { ok: true, userId: created.user_id, linkId: created.id, newlyLinked: true }
}
