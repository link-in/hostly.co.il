import { after, NextResponse, type NextRequest } from 'next/server'
import { getAssistantConfig, isAssistantEnabled } from '@/lib/ai-assistant/config'
import { getWhatsAppConfig, isWhatsAppAssistantEnabled, type WhatsAppConfig } from '@/lib/ai-assistant/whatsapp/config'
import { parseIncomingMessages } from '@/lib/ai-assistant/whatsapp/incomingMessages'
import { createProcessDeps, processIncomingMessage } from '@/lib/ai-assistant/whatsapp/processMessage'
import { isValidSignature, resolveVerificationChallenge } from '@/lib/ai-assistant/whatsapp/webhookSecurity'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const notFound = () => new NextResponse(null, { status: 404 })

function loadEnabledConfig(): WhatsAppConfig | null {
  return isWhatsAppAssistantEnabled(isAssistantEnabled()) ? getWhatsAppConfig() : null
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/** Meta's subscription handshake when the webhook URL is registered. */
export async function GET(request: NextRequest) {
  const config = loadEnabledConfig()
  if (!config?.verifyToken) return notFound()

  const challenge = resolveVerificationChallenge(request.nextUrl.searchParams, config.verifyToken)
  if (!challenge) return new NextResponse(null, { status: 403 })
  return new NextResponse(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
}

/**
 * Incoming messages and status updates. Meta retries anything not acknowledged within a few seconds,
 * so the call is acknowledged right away and the messages are handled after the response, in order.
 */
export async function POST(request: NextRequest) {
  const config = loadEnabledConfig()
  if (!config?.appSecret) return notFound()

  const rawBody = await request.text()
  if (!isValidSignature(rawBody, request.headers.get('x-hub-signature-256'), config.appSecret)) {
    return new NextResponse(null, { status: 401 })
  }

  const messages = parseIncomingMessages(parseJson(rawBody), config.phoneNumberId)
  if (messages.length > 0) {
    const deps = createProcessDeps(getAssistantConfig(), config)
    after(async () => {
      for (const message of messages) await processIncomingMessage(message, deps)
    })
  }
  return new NextResponse(null, { status: 200 })
}
