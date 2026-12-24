import { describe, expect, it, vi } from 'vitest'
import type { StayQuery } from '../stay'
import { readDirectSite } from './directReader'

const stay: StayQuery = { checkIn: '2027-01-10', checkOut: '2027-01-12', adults: 2, children: 3 }

describe('readDirectSite', () => {
  it("asks the site's own price calculation for the stay and the guests", async () => {
    const request = vi.fn(async () => ({ status: 200, body: { price: 1700 } }))
    expect(await readDirectSite('https://my-place.co.il/some-page', stay, request)).toMatchObject({ status: 'read', total: 1700 })
    expect(request).toHaveBeenCalledExactlyOnceWith('https://my-place.co.il/api/public/calculate-price', {
      checkIn: '2027-01-10',
      checkOut: '2027-01-12',
      numAdult: 2,
      numChild: 3,
    })
  })

  it('reads the published nights of a site built with Hostly from its public address', async () => {
    const nights = ['2027-01-10', '2027-01-11'].map((date) => ({ date, price: 700, available: true, minStay: 1 }))
    const request = vi.fn(async () => ({ status: 200, body: { nights } }))
    expect(await readDirectSite('https://my-place.hostly.co.il', stay, request)).toMatchObject({ status: 'read', total: 1400 })
    expect(request).toHaveBeenCalledExactlyOnceWith('https://my-place.hostly.co.il/api/sites/my-place/availability')
  })

  it('shows no price when the site does not give one', async () => {
    const request = vi.fn(async () => ({ status: 404, body: null }))
    expect(await readDirectSite('https://my-place.co.il', stay, request)).toMatchObject({ status: 'failed', total: null })
  })
})
