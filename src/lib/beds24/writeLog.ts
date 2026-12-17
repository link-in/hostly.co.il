/**
 * Log of writes sent to Beds24 (table `beds24_write_log`, migration 013).
 * Never throws: a failed log write must not fail the Beds24 write it describes.
 */
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { CreditSnapshot } from './credits'

export interface Beds24WriteLogEntry {
  userId?: string
  source: string
  method: string
  path: string
  httpStatus: number | null
  success: boolean
  error?: string
  credits?: CreditSnapshot
  payload?: unknown
}

export async function logBeds24Write(entry: Beds24WriteLogEntry): Promise<void> {
  try {
    const { error } = await createServiceRoleClient().from('beds24_write_log').insert({
      user_id: entry.userId ?? null,
      source: entry.source,
      method: entry.method,
      path: entry.path,
      http_status: entry.httpStatus,
      success: entry.success,
      error: entry.error ?? null,
      request_cost: entry.credits?.requestCost ?? null,
      credits_remaining: entry.credits?.remaining ?? null,
      payload: entry.payload ?? null,
    })
    if (error) console.warn('[Beds24WriteLog] insert failed:', error.message)
  } catch (err) {
    console.warn('[Beds24WriteLog] insert threw:', err instanceof Error ? err.message : String(err))
  }
}
