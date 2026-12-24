import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isPublicAddress, requestPublicJson } from './publicRequest'

const { lookup } = vi.hoisted(() => ({ lookup: vi.fn() }))
vi.mock('node:dns/promises', () => ({ lookup, default: { lookup } }))

const fetchMock = vi.fn()

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
  fetchMock.mockResolvedValue(new Response('{"price":1400}', { status: 200 }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('isPublicAddress', () => {
  it.each(['93.184.216.34', '76.76.21.21', '2606:4700::1111'])('accepts %s', (address) => {
    expect(isPublicAddress(address)).toBe(true)
  })

  it.each(['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1'])(
    'rejects %s',
    (address) => {
      expect(isPublicAddress(address)).toBe(false)
    },
  )
})

describe('requestPublicJson', () => {
  it('posts the payload and returns the status and the JSON', async () => {
    expect(await requestPublicJson('https://my-place.co.il/api/price', { adults: 2 })).toEqual({ status: 200, body: { price: 1400 } })
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: '{"adults":2}', redirect: 'error', cache: 'no-store' })
  })

  it('sends a GET when there is no payload', async () => {
    await requestPublicJson('https://my-place.co.il/api/nights')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'GET', body: undefined })
  })

  it('returns no body when the answer is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('<html></html>', { status: 404 }))
    expect(await requestPublicJson('https://my-place.co.il/api/price', {})).toEqual({ status: 404, body: null })
  })

  it('does not contact a host that leads to a private address', async () => {
    lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }, { address: '169.254.169.254', family: 4 }])
    await expect(requestPublicJson('https://my-place.co.il/api/price', {})).rejects.toThrow('public host')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not contact an address that is not https', async () => {
    await expect(requestPublicJson('http://my-place.co.il/api/price', {})).rejects.toThrow('https')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
