import { vi, describe, it, expect, beforeEach } from 'vitest'
import { createFakeSupabaseClient, type FakeSupabaseClient } from '@/__tests__/helpers/fakeSupabase'
import {
  createWhatsAppLink,
  findUserIdsByPhone,
  findWhatsAppLink,
  identifySender,
  phoneLookupVariants,
  type IdentifyDeps,
  type WhatsAppLink,
} from './senderIdentity'

let fakeClient: FakeSupabaseClient
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => fakeClient }))

const PHONE = '+972501234567'
const now = new Date('2026-10-22T18:00:00.000Z')

beforeEach(() => {
  fakeClient = createFakeSupabaseClient({ users: [], whatsapp_users: [] })
})

describe('phoneLookupVariants', () => {
  it('covers the international and local forms of an Israeli number', () => {
    expect(phoneLookupVariants(PHONE)).toEqual(['+972501234567', '972501234567', '0501234567', '050-123-4567', '050-1234567'])
  })

  it('uses only the international forms for a foreign number', () => {
    expect(phoneLookupVariants('+33612345678')).toEqual(['+33612345678', '33612345678'])
  })
})

describe('findUserIdsByPhone', () => {
  it('matches primary and secondary phones stored in different formats', async () => {
    fakeClient.__table('users').push(
      { id: 'u-primary', phone_number: '050-123-4567', secondary_phone_number: null },
      { id: 'u-secondary', phone_number: '0529999999', secondary_phone_number: '972501234567' },
      { id: 'u-other', phone_number: '0509999999', secondary_phone_number: null },
    )
    expect((await findUserIdsByPhone(PHONE)).sort()).toEqual(['u-primary', 'u-secondary'])
  })

  it('counts a user once when both phones match', async () => {
    fakeClient.__table('users').push({ id: 'u-1', phone_number: PHONE, secondary_phone_number: '0501234567' })
    expect(await findUserIdsByPhone(PHONE)).toEqual(['u-1'])
  })
})

describe('WhatsApp links', () => {
  it('creates a verified, active link and finds it again', async () => {
    const created = await createWhatsAppLink('u-1', PHONE, 'צור', now)

    expect(created).toMatchObject({ user_id: 'u-1', phone_e164: PHONE, is_active: true })
    expect(fakeClient.__table('whatsapp_users')[0]).toMatchObject({ display_name: 'צור', verified_at: now.toISOString() })
    expect(await findWhatsAppLink(PHONE)).toMatchObject({ id: created.id, user_id: 'u-1' })
  })

  it('returns the existing link when a concurrent message created it first', async () => {
    const existing = { id: 'link-1', user_id: 'u-1', phone_e164: PHONE, is_active: true }
    const client = createFakeSupabaseClient({ whatsapp_users: [existing] })
    fakeClient = {
      ...client,
      from: (table: string) => {
        const builder = client.from(table)
        if (table !== 'whatsapp_users') return builder
        return Object.assign(builder, {
          insert: () => ({ then: (resolve: (value: unknown) => void) => resolve({ error: { code: '23505', message: 'duplicate key' } }) }),
        })
      },
    } as FakeSupabaseClient

    expect(await createWhatsAppLink('u-1', PHONE, null, now)).toMatchObject({ id: 'link-1' })
  })
})

describe('identifySender', () => {
  function makeDeps(overrides: Partial<IdentifyDeps> = {}): IdentifyDeps {
    return {
      findWhatsAppLink: vi.fn<IdentifyDeps['findWhatsAppLink']>().mockResolvedValue(null),
      findUserIdsByPhone: vi.fn<IdentifyDeps['findUserIdsByPhone']>().mockResolvedValue([]),
      createWhatsAppLink: vi.fn<IdentifyDeps['createWhatsAppLink']>(async (userId, phone) => ({
        id: 'new-link',
        user_id: userId,
        phone_e164: phone,
        is_active: true,
      })),
      ...overrides,
    }
  }
  const link = (isActive: boolean): WhatsAppLink => ({ id: 'link-1', user_id: 'u-1', phone_e164: PHONE, is_active: isActive })

  it('uses an existing active link without looking at users', async () => {
    const deps = makeDeps({ findWhatsAppLink: vi.fn<IdentifyDeps['findWhatsAppLink']>().mockResolvedValue(link(true)) })
    expect(await identifySender(PHONE, null, deps)).toEqual({ ok: true, userId: 'u-1', linkId: 'link-1', newlyLinked: false })
    expect(deps.findUserIdsByPhone).not.toHaveBeenCalled()
  })

  it('refuses a disabled link even if the phone matches a user', async () => {
    const deps = makeDeps({
      findWhatsAppLink: vi.fn<IdentifyDeps['findWhatsAppLink']>().mockResolvedValue(link(false)),
      findUserIdsByPhone: vi.fn<IdentifyDeps['findUserIdsByPhone']>().mockResolvedValue(['u-1']),
    })
    expect(await identifySender(PHONE, null, deps)).toEqual({ ok: false, code: 'inactive' })
    expect(deps.createWhatsAppLink).not.toHaveBeenCalled()
  })

  it('links the single user whose owner phone matches', async () => {
    const deps = makeDeps({ findUserIdsByPhone: vi.fn<IdentifyDeps['findUserIdsByPhone']>().mockResolvedValue(['u-7']) })
    expect(await identifySender(PHONE, 'צור', deps)).toEqual({ ok: true, userId: 'u-7', linkId: 'new-link', newlyLinked: true })
    expect(deps.createWhatsAppLink).toHaveBeenCalledWith('u-7', PHONE, 'צור')
  })

  it('refuses an unknown number', async () => {
    expect(await identifySender(PHONE, null, makeDeps())).toEqual({ ok: false, code: 'unknown' })
  })

  it('refuses and links nothing when several users share the number', async () => {
    const deps = makeDeps({ findUserIdsByPhone: vi.fn<IdentifyDeps['findUserIdsByPhone']>().mockResolvedValue(['u-1', 'u-2']) })
    expect(await identifySender(PHONE, null, deps)).toEqual({ ok: false, code: 'ambiguous' })
    expect(deps.createWhatsAppLink).not.toHaveBeenCalled()
  })

  it('respects a link that a concurrent message created as disabled', async () => {
    const deps = makeDeps({
      findUserIdsByPhone: vi.fn<IdentifyDeps['findUserIdsByPhone']>().mockResolvedValue(['u-1']),
      createWhatsAppLink: vi.fn<IdentifyDeps['createWhatsAppLink']>().mockResolvedValue(link(false)),
    })
    expect(await identifySender(PHONE, null, deps)).toEqual({ ok: false, code: 'inactive' })
  })
})
