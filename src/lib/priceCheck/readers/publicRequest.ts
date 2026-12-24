/**
 * Asks a public website for JSON, the way a visitor's browser does. The address
 * comes from a saved link, so it may only lead to a public host over https, and
 * redirects are not followed.
 */
import { lookup } from 'node:dns/promises'
import { BlockList, isIPv6 } from 'node:net'

const REQUEST_TIMEOUT_MS = 20_000

const PRIVATE_IPV4: readonly [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
]
const PRIVATE_IPV6: readonly [string, number][] = [
  ['::', 128],
  ['::1', 128],
  ['::ffff:0:0', 96],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
]

function blockList(subnets: readonly [string, number][], family: 'ipv4' | 'ipv6'): BlockList {
  const list = new BlockList()
  subnets.forEach(([network, prefix]) => list.addSubnet(network, prefix, family))
  return list
}

// Two lists: in a shared one, the IPv4-mapped IPv6 range also matches every IPv4 address.
const privateIpv4 = blockList(PRIVATE_IPV4, 'ipv4')
const privateIpv6 = blockList(PRIVATE_IPV6, 'ipv6')

export const isPublicAddress = (address: string): boolean =>
  isIPv6(address) ? !privateIpv6.check(address, 'ipv6') : !privateIpv4.check(address, 'ipv4')

async function assertPublicHost(url: URL): Promise<void> {
  if (url.protocol !== 'https:') throw new Error('Only https addresses are read')
  const addresses = await lookup(url.hostname, { all: true })
  if (addresses.length === 0 || !addresses.every(({ address }) => isPublicAddress(address))) {
    throw new Error('The address does not lead to a public host')
  }
}

export interface PublicResponse {
  status: number
  /** The parsed JSON, or null when the answer is not JSON. */
  body: unknown
}

export type PublicRequest = (url: string, payload?: unknown) => Promise<PublicResponse>

/** GET, or POST when there is a payload. */
export const requestPublicJson: PublicRequest = async (address, payload) => {
  const url = new URL(address)
  await assertPublicHost(url)
  const response = await fetch(url, {
    method: payload === undefined ? 'GET' : 'POST',
    headers: { Accept: 'application/json', ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: payload === undefined ? undefined : JSON.stringify(payload),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}
