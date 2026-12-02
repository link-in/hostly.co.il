import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth/authOptions'
import { getSimulatorConfig } from '@/lib/ai-assistant/whatsapp/simulator/availability'
import { getOwnerPhone } from '@/lib/ai-assistant/whatsapp/simulator/ownerPhone'
import SimulatorChat from './components/SimulatorChat'

export const metadata: Metadata = {
  title: 'סימולטור ווטסאפ | Hostly',
}

export const dynamic = 'force-dynamic'

export default async function WhatsAppSimulatorPage() {
  if (!getSimulatorConfig()) notFound()
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) redirect('/')
  return <SimulatorChat defaultPhone={await getOwnerPhone(session.user.id)} />
}
