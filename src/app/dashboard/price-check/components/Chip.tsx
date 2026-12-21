import type { ReactNode } from 'react'
import type { Tone } from '@/lib/priceCheck/client/presentation'

export const TONE_CLASSES: Record<Tone, string> = {
  good: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  bad: 'border-rose-200 bg-rose-50 text-rose-800',
  warn: 'border-amber-200 bg-amber-50 text-amber-800',
  neutral: 'border-slate-200 bg-slate-50 text-slate-700',
}

interface ChipProps {
  tone: Tone
  children: ReactNode
  testId?: string
}

export function Chip({ tone, children, testId }: ChipProps) {
  return (
    <span
      data-testid={testId}
      data-tone={tone}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  )
}
