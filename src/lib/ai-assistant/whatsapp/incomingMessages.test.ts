import { describe, it, expect } from 'vitest'
import { parseIncomingMessages } from './incomingMessages'

const ACTION_ID = '7d2c9a8e-4f1b-4c3d-9e6a-1b2c3d4e5f60'
const PHONE_NUMBER_ID = '1098765'

function webhook(messages: unknown[], extra: Record<string, unknown> = {}, phoneNumberId = PHONE_NUMBER_ID) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA_ID',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '15550001111', phone_number_id: phoneNumberId },
              contacts: [{ wa_id: '972501234567', profile: { name: 'צור' } }],
              messages,
              ...extra,
            },
          },
        ],
      },
    ],
  }
}

const textMessage = { from: '972501234567', id: 'wamid.text', timestamp: '1792700000', type: 'text', text: { body: '  מה פנוי מחר?  ' } }
const buttonMessage = (id: string) => ({
  from: '972501234567',
  id: 'wamid.button',
  timestamp: '1792700060',
  type: 'interactive',
  interactive: { type: 'button_reply', button_reply: { id, title: 'אשר' } },
})

describe('parseIncomingMessages', () => {
  it('parses a text message with sender, time and profile name', () => {
    expect(parseIncomingMessages(webhook([textMessage]), PHONE_NUMBER_ID)).toEqual([
      {
        kind: 'text',
        messageId: 'wamid.text',
        fromE164: '+972501234567',
        receivedAt: new Date(1792700000 * 1000),
        profileName: 'צור',
        text: 'מה פנוי מחר?',
      },
    ])
  })

  it('parses a confirm button press', () => {
    expect(parseIncomingMessages(webhook([buttonMessage(`confirm:${ACTION_ID}`)]))).toMatchObject([
      { kind: 'button', decision: 'confirm', actionId: ACTION_ID, messageId: 'wamid.button' },
    ])
  })

  it('treats a button with an unknown id as unsupported rather than guessing', () => {
    expect(parseIncomingMessages(webhook([buttonMessage('approve:everything')]))).toMatchObject([{ kind: 'unsupported', type: 'interactive' }])
  })

  it.each([
    { type: 'audio', audio: { id: 'media' } },
    { type: 'image', image: { id: 'media' } },
    { type: 'text', text: { body: '   ' } },
  ])('marks $type messages without usable text as unsupported', (shape) => {
    const [message] = parseIncomingMessages(webhook([{ from: '972501234567', id: 'wamid.x', timestamp: '1', ...shape }]))
    expect(message).toMatchObject({ kind: 'unsupported', type: shape.type })
  })

  it('ignores status-only updates', () => {
    const statuses = [{ id: 'wamid.out', status: 'delivered', timestamp: '1', recipient_id: '972501234567' }]
    expect(parseIncomingMessages(webhook([], { messages: undefined, statuses }))).toEqual([])
  })

  it('ignores messages addressed to another phone number of the app', () => {
    expect(parseIncomingMessages(webhook([textMessage], {}, '999'), PHONE_NUMBER_ID)).toEqual([])
  })

  it('skips a malformed message but keeps the rest of the batch', () => {
    const broken = { ...textMessage, id: 'wamid.broken', from: '+972-50' }
    expect(parseIncomingMessages(webhook([broken, textMessage])).map((m) => m.messageId)).toEqual(['wamid.text'])
  })

  it.each([null, 'text', {}, { object: 'page', entry: [] }, { object: 'whatsapp_business_account', entry: 'x' }])(
    'returns nothing for a non-WhatsApp body %j',
    (body) => {
      expect(parseIncomingMessages(body)).toEqual([])
    },
  )

  it('ignores changes for other fields', () => {
    const body = webhook([textMessage])
    body.entry[0].changes[0].field = 'account_update'
    expect(parseIncomingMessages(body)).toEqual([])
  })
})
