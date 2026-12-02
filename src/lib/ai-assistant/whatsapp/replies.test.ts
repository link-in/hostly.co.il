import { describe, it, expect } from 'vitest'
import { proposalSummary } from './replies'

const stay = {
  propertyId: 306559,
  roomId: 638851,
  roomName: 'חדר 1',
  from: '2026-10-29',
  to: '2026-10-30',
  checkIn: '2026-10-29',
  checkOut: '2026-10-31',
  nights: 2,
}

describe('proposalSummary', () => {
  it('lists the room, exact nights and reason of a block', () => {
    const text = proposalSummary({ actionType: 'block_dates', payload: { ...stay, reason: 'שיפוץ' } })
    expect(text).toContain('*חסימת תאריכים*')
    expect(text).toContain('חדר: חדר 1')
    expect(text).toContain('לילות: 29.10–30.10 (2 לילות)')
    expect(text).toContain('סיבה: שיפוץ')
    expect(text).toContain('בתוקף 15 דקות')
  })

  it('lists the base price and every channel price of a price update', () => {
    const text = proposalSummary({
      actionType: 'update_price',
      payload: {
        ...stay,
        newPrice: 500,
        channelPrices: [
          { channelKey: 'airbnb', name: 'Airbnb', price: 605 },
          { channelKey: 'direct', name: 'הזמנה ישירה', price: 500 },
        ],
      },
    })
    expect(text).toContain('*עדכון מחיר בסיס*')
    expect(text).toMatch(/מחיר חדש: .*500/)
    expect(text).toMatch(/Airbnb: .*605/)
    expect(text).toMatch(/הזמנה ישירה: .*500/)
  })
})
