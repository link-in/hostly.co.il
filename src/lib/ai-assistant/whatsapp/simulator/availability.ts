import { isAssistantEnabled } from '../../config'
import { getWhatsAppConfig, isWhatsAppAssistantEnabled, type WhatsAppConfig } from '../config'

/** The simulator signs requests with the real app secret, so it must never run in production. */
export function getSimulatorConfig(nodeEnv: string | undefined = process.env.NODE_ENV): WhatsAppConfig | null {
  if (nodeEnv === 'production') return null
  if (!isWhatsAppAssistantEnabled(isAssistantEnabled())) return null
  const config = getWhatsAppConfig()
  return config.transport === 'simulator' && config.appSecret ? config : null
}
