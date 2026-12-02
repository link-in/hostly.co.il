import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizePhoneNumber } from '@/lib/utils/phoneFormatter'

/** The profile phone, so the simulator starts as the logged-in owner. Empty when none is set. */
export async function getOwnerPhone(userId: string): Promise<string> {
  const { data } = await createServiceRoleClient().from('users').select('phone_number').eq('id', userId).maybeSingle()
  const phone = (data as { phone_number?: string | null } | null)?.phone_number
  return phone ? normalizePhoneNumber(phone) : ''
}
