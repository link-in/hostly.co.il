'use client'

import { useMemo, type ReactNode } from 'react'
import { siteAvailabilityResponseSchema } from '@/lib/landingBuilder/availability/nightlyRates'
import type { ServerRenderedNights } from '@/lib/landingBuilder/availability/siteAvailability'
import type { StayDeepLink } from '@/lib/landingBuilder/stayDeepLink'
import { AvailabilitySourceProvider, LandingQueryProvider } from './availabilitySource'
import { InitialStayProvider } from './initialStay'

async function fetchSiteNights(address: string) {
  const response = await fetch(`/api/sites/${encodeURIComponent(address)}/availability`)
  if (!response.ok) return null
  const parsed = siteAvailabilityResponseSchema.safeParse(await response.json())
  return parsed.success ? parsed.data.nights : null
}

interface PublicSiteAvailabilityProps {
  address: string
  initialNights: ServerRenderedNights | null
  initialStay: StayDeepLink | null
  children: ReactNode
}

export default function PublicSiteAvailability({ address, initialNights, initialStay, children }: PublicSiteAvailabilityProps) {
  const source = useMemo(
    () => ({ key: `site:${address}`, load: () => fetchSiteNights(address), initial: initialNights }),
    [address, initialNights],
  )
  return (
    <LandingQueryProvider>
      <AvailabilitySourceProvider source={source}>
        <InitialStayProvider stay={initialStay}>{children}</InitialStayProvider>
      </AvailabilitySourceProvider>
    </LandingQueryProvider>
  )
}
