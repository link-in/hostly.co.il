'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { StayDeepLink } from '@/lib/landingBuilder/stayDeepLink'

const InitialStayContext = createContext<StayDeepLink | null>(null)

/** The stay a deep link opened the site on; the wizard preview has none. */
export function InitialStayProvider({ stay, children }: { stay: StayDeepLink | null; children: ReactNode }) {
  return <InitialStayContext.Provider value={stay}>{children}</InitialStayContext.Provider>
}

export const useInitialStay = () => useContext(InitialStayContext)
