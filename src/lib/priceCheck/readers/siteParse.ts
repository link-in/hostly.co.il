import type { ChannelOffer } from '../types'

/** What a page parser concluded. The reader adds the channel, the link and the timing. */
export interface SiteParse {
  status: 'read' | 'unavailable' | 'blocked' | 'failed'
  total: number | null
  priceText: string | null
  message: string | null
  totalWithVat?: number | null
  extraCharges?: number | null
  extraText?: string | null
  offers?: ChannelOffer[]
}
