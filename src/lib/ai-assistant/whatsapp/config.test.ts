import { describe, it, expect } from 'vitest'
import { DEFAULT_GRAPH_API_VERSION, parseWhatsAppConfig } from './config'

const metaEnv = {
  WHATSAPP_ASSISTANT_ENABLED: 'true',
  WHATSAPP_APP_SECRET: 'secret',
  WHATSAPP_VERIFY_TOKEN: 'verify',
  WHATSAPP_ACCESS_TOKEN: 'token',
  WHATSAPP_PHONE_NUMBER_ID: '123456789',
}

describe('parseWhatsAppConfig', () => {
  it('is disabled with Meta defaults when nothing is set', () => {
    expect(parseWhatsAppConfig({})).toEqual({
      enabled: false,
      transport: 'meta',
      appSecret: undefined,
      verifyToken: undefined,
      accessToken: undefined,
      phoneNumberId: undefined,
      graphApiVersion: DEFAULT_GRAPH_API_VERSION,
    })
  })

  it('accepts a complete Meta configuration', () => {
    expect(parseWhatsAppConfig(metaEnv)).toMatchObject({ enabled: true, transport: 'meta', phoneNumberId: '123456789' })
  })

  it.each(['WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID'])(
    'requires %s for the Meta transport',
    (key) => {
      expect(() => parseWhatsAppConfig({ ...metaEnv, [key]: '' })).toThrow(new RegExp(key))
    },
  )

  it('needs only the secret and verify token for the simulator', () => {
    const config = parseWhatsAppConfig({
      WHATSAPP_ASSISTANT_ENABLED: 'true',
      WHATSAPP_ASSISTANT_TRANSPORT: 'simulator',
      WHATSAPP_APP_SECRET: 'secret',
      WHATSAPP_VERIFY_TOKEN: 'verify',
    })
    expect(config).toMatchObject({ enabled: true, transport: 'simulator', accessToken: undefined })
  })

  it('rejects a malformed phone number id and API version', () => {
    expect(() => parseWhatsAppConfig({ WHATSAPP_PHONE_NUMBER_ID: '+972' })).toThrow()
    expect(() => parseWhatsAppConfig({ WHATSAPP_GRAPH_API_VERSION: '23' })).toThrow()
  })
})
