import { z } from 'zod'

export const DEFAULT_GRAPH_API_VERSION = 'v23.0'
export const WHATSAPP_TRANSPORTS = ['meta', 'simulator'] as const
export type WhatsAppTransport = (typeof WHATSAPP_TRANSPORTS)[number]

const optionalText = z.string().trim().min(1).optional()

const whatsAppEnvSchema = z
  .object({
    WHATSAPP_ASSISTANT_ENABLED: z
      .enum(['true', 'false', '1', '0'])
      .optional()
      .transform((value) => value === 'true' || value === '1'),
    WHATSAPP_ASSISTANT_TRANSPORT: z.enum(WHATSAPP_TRANSPORTS).default('meta'),
    WHATSAPP_APP_SECRET: optionalText,
    WHATSAPP_VERIFY_TOKEN: optionalText,
    WHATSAPP_ACCESS_TOKEN: optionalText,
    WHATSAPP_PHONE_NUMBER_ID: z.string().trim().regex(/^\d+$/).optional(),
    WHATSAPP_GRAPH_API_VERSION: z.string().trim().regex(/^v\d+\.\d+$/).default(DEFAULT_GRAPH_API_VERSION),
  })
  .superRefine((env, ctx) => {
    if (!env.WHATSAPP_ASSISTANT_ENABLED) return
    const required: (keyof typeof env)[] = ['WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN']
    if (env.WHATSAPP_ASSISTANT_TRANSPORT === 'meta') required.push('WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID')
    for (const key of required) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required when WHATSAPP_ASSISTANT_ENABLED is true` })
    }
  })

export interface WhatsAppConfig {
  enabled: boolean
  transport: WhatsAppTransport
  appSecret: string | undefined
  verifyToken: string | undefined
  accessToken: string | undefined
  phoneNumberId: string | undefined
  graphApiVersion: string
}

/** Parses WhatsApp assistant settings. Throws on invalid configuration. */
export function parseWhatsAppConfig(env: Record<string, string | undefined>): WhatsAppConfig {
  const read = (key: string) => env[key] || undefined
  const parsed = whatsAppEnvSchema.parse({
    WHATSAPP_ASSISTANT_ENABLED: read('WHATSAPP_ASSISTANT_ENABLED'),
    WHATSAPP_ASSISTANT_TRANSPORT: read('WHATSAPP_ASSISTANT_TRANSPORT'),
    WHATSAPP_APP_SECRET: read('WHATSAPP_APP_SECRET'),
    WHATSAPP_VERIFY_TOKEN: read('WHATSAPP_VERIFY_TOKEN'),
    WHATSAPP_ACCESS_TOKEN: read('WHATSAPP_ACCESS_TOKEN'),
    WHATSAPP_PHONE_NUMBER_ID: read('WHATSAPP_PHONE_NUMBER_ID'),
    WHATSAPP_GRAPH_API_VERSION: read('WHATSAPP_GRAPH_API_VERSION'),
  })
  return {
    enabled: parsed.WHATSAPP_ASSISTANT_ENABLED,
    transport: parsed.WHATSAPP_ASSISTANT_TRANSPORT,
    appSecret: parsed.WHATSAPP_APP_SECRET,
    verifyToken: parsed.WHATSAPP_VERIFY_TOKEN,
    accessToken: parsed.WHATSAPP_ACCESS_TOKEN,
    phoneNumberId: parsed.WHATSAPP_PHONE_NUMBER_ID,
    graphApiVersion: parsed.WHATSAPP_GRAPH_API_VERSION,
  }
}

export function getWhatsAppConfig(): WhatsAppConfig {
  return parseWhatsAppConfig(process.env)
}

/** WhatsApp runs only when the assistant itself is enabled too; callers check both. */
export function isWhatsAppAssistantEnabled(assistantEnabled: boolean): boolean {
  if (!assistantEnabled) return false
  try {
    return getWhatsAppConfig().enabled
  } catch (err) {
    console.error('[ai-assistant/whatsapp] Invalid configuration, WhatsApp disabled:', err)
    return false
  }
}
