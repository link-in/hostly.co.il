import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import { getRoomAvailability } from '@/lib/landingBuilder/availability/serverAvailability'
import { GET } from './route'

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('@/lib/auth/authOptions', () => ({ authOptions: {} }))
vi.mock('@/lib/landingBuilder/availability/serverAvailability', () => ({ getRoomAvailability: vi.fn() }))

const OWNER = { user: { id: 'user-1', propertyId: 'prop-1', roomId: '100,200' } }
const NIGHTS = [{ date: '2027-01-10', price: 700, available: true, minStay: 2 }]

const get = (query = '') => GET(new NextRequest(`http://localhost/api/dashboard/price-check/calendar${query}`))

describe('GET /api/dashboard/price-check/calendar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue(OWNER as never)
    vi.mocked(getRoomAvailability).mockResolvedValue(NIGHTS)
  })

  it('answers 401 without a session', async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)

    expect((await get()).status).toBe(401)
    expect(getRoomAvailability).not.toHaveBeenCalled()
  })

  it('returns the nights of the first room of the user', async () => {
    const res = await get()

    expect(await res.json()).toEqual({ nights: NIGHTS })
    expect(getRoomAvailability).toHaveBeenCalledWith({ userId: 'user-1', roomId: '100' })
  })

  it('returns the nights of another room of the same user', async () => {
    await get('?roomId=200')

    expect(getRoomAvailability).toHaveBeenCalledWith({ userId: 'user-1', roomId: '200' })
  })

  it('refuses a room that belongs to someone else', async () => {
    expect((await get('?roomId=999')).status).toBe(403)
    expect(getRoomAvailability).not.toHaveBeenCalled()
  })

  it('answers 502 when the calendar cannot be loaded', async () => {
    vi.mocked(getRoomAvailability).mockResolvedValue(null)

    expect((await get()).status).toBe(502)
  })

  it('gives the demo account a sample calendar without loading real data', async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: 'demo', isDemo: true } } as never)

    const body = await (await get()).json()

    expect(body.nights.length).toBeGreaterThan(100)
    expect(getRoomAvailability).not.toHaveBeenCalled()
  })
})
