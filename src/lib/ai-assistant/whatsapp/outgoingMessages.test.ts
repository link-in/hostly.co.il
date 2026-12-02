import { describe, it, expect } from 'vitest'
import { MAX_INTERACTIVE_BODY, MAX_TEXT_BODY, buildMetaPayload, fitText, toMetaRecipient } from './outgoingMessages'

const ACTION_ID = '7d2c9a8e-4f1b-4c3d-9e6a-1b2c3d4e5f60'

describe('fitText', () => {
  it('keeps text within the limit unchanged, apart from trimming', () => {
    expect(fitText('  שלום  ', 10)).toBe('שלום')
  })

  it('cuts over-long text and marks the cut', () => {
    const result = fitText('א'.repeat(20), 10)
    expect(Array.from(result)).toHaveLength(10)
    expect(result.endsWith('…')).toBe(true)
  })

  it('does not split a multi-unit character', () => {
    expect(fitText('😀😀😀', 2)).toBe('😀…')
  })
})

describe('toMetaRecipient', () => {
  it('strips the plus sign', () => {
    expect(toMetaRecipient('+972501234567')).toBe('972501234567')
  })

  it.each(['972501234567', '+0501234567', '050-1234567', ''])('rejects %j', (phone) => {
    expect(() => toMetaRecipient(phone)).toThrow()
  })
})

describe('buildMetaPayload', () => {
  it('builds a text message', () => {
    expect(buildMetaPayload({ kind: 'text', to: '+972501234567', body: 'שלום' })).toEqual({
      messaging_product: 'whatsapp',
      to: '972501234567',
      type: 'text',
      text: { body: 'שלום' },
    })
  })

  it('builds confirm and reject buttons carrying the action id', () => {
    const payload = buildMetaPayload({ kind: 'confirm_buttons', to: '+972501234567', body: 'לחסום?', actionId: ACTION_ID })
    expect(payload).toMatchObject({
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: 'לחסום?' },
        action: {
          buttons: [
            { type: 'reply', reply: { id: `confirm:${ACTION_ID}`, title: 'אשר' } },
            { type: 'reply', reply: { id: `reject:${ACTION_ID}`, title: 'בטל' } },
          ],
        },
      },
    })
  })

  it('applies the per-kind body limits', () => {
    const long = 'א'.repeat(MAX_TEXT_BODY + 50)
    const text = buildMetaPayload({ kind: 'text', to: '+972501234567', body: long }) as unknown as { text: { body: string } }
    const buttons = buildMetaPayload({ kind: 'confirm_buttons', to: '+972501234567', body: long, actionId: ACTION_ID }) as unknown as {
      interactive: { body: { text: string } }
    }
    expect(Array.from(text.text.body)).toHaveLength(MAX_TEXT_BODY)
    expect(Array.from(buttons.interactive.body.text)).toHaveLength(MAX_INTERACTIVE_BODY)
  })
})
