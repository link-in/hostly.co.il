'use client'

import { ExternalLink, RefreshCw } from 'lucide-react'
import { Card } from '@/components/ui'
import { compareSiteToBeds24, type PriceComparison } from '@/lib/priceCheck/comparison'
import {
  CHANNEL_NAMES,
  formatClock,
  formatShekels,
  READ_STATUS_LABELS,
  READ_STATUS_TONES,
  SOURCE_LABELS,
  verdictLabel,
  verdictTone,
} from '@/lib/priceCheck/client/presentation'
import type { Beds24Quote, ChannelReading, ChannelReadStatus } from '@/lib/priceCheck/types'
import type { ChannelReadingState } from '../usePriceCheck'
import { Chip, TONE_CLASSES } from './Chip'

interface ChannelResultCardProps {
  state: ChannelReadingState
  quote: Beds24Quote | undefined
  onOpenSettings: () => void
}

const linkButton =
  'inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs! font-medium text-[var(--hb)]! no-underline! hover:underline! disabled:cursor-default disabled:opacity-50'

const PRICE_CAPTIONS: Record<ChannelReadStatus, string> = {
  read: 'המחיר שהאתר מציג לכל השהייה',
  unavailable: 'האתר אינו מציג מחיר לשהייה',
  blocked: 'המחיר לא נקרא מהאתר',
  not_configured: 'המחיר לא נקרא מהאתר',
  failed: 'המחיר לא נקרא מהאתר',
}

function SitePrice({ reading }: { reading: ChannelReading }) {
  return (
    <div>
      <p className="m-0! text-3xl font-bold tabular-nums text-[var(--htxt-1)]" data-testid={`channel-total-${reading.channel}`}>
        {reading.total === null ? '—' : formatShekels(reading.total)}
      </p>
      <p className="m-0! text-xs text-[var(--htxt-3)]">
        {PRICE_CAPTIONS[reading.status]}
      </p>
    </div>
  )
}

function ExtraCharges({ reading }: { reading: ChannelReading }) {
  if (reading.extraCharges === null && !reading.extraText) return null
  return (
    <p className="m-0! text-xs text-[var(--htxt-2)]" data-testid={`channel-extra-${reading.channel}`}>
      {reading.extraCharges !== null && reading.total !== null
        ? `האתר מוסיף ${formatShekels(reading.extraCharges)} מסים וחיובים. סך הכול לאורח: ${formatShekels(reading.total + reading.extraCharges)}.`
        : `הערת האתר: ${reading.extraText}`}
    </p>
  )
}

function Verdict({ comparison, channel }: { comparison: PriceComparison; channel: string }) {
  if (comparison.verdict === 'no_comparison') return null
  const tone = verdictTone(comparison.verdict)
  return (
    <p
      className={`m-0! rounded-lg border px-3 py-2 text-sm font-medium ${TONE_CLASSES[tone]}`}
      data-testid={`channel-verdict-${channel}`}
      data-verdict={comparison.verdict}
    >
      {verdictLabel(comparison)}
    </p>
  )
}

function Offers({ reading }: { reading: ChannelReading }) {
  if (reading.offers.length < 2) return null
  return (
    <ul className="m-0! flex list-none flex-col gap-0.5 p-0! text-xs text-[var(--htxt-2)]">
      {reading.offers.map((offer, index) => (
        <li key={`${offer.label}-${index}`} className="flex justify-between gap-3">
          <span className="truncate">{offer.label}</span>
          <span className="tabular-nums">{formatShekels(offer.price)}</span>
        </li>
      ))}
    </ul>
  )
}

function ReadingDetails({ reading, quote, onOpenSettings }: { reading: ChannelReading } & Omit<ChannelResultCardProps, 'state'>) {
  return (
    <div className="flex flex-col gap-3">
      <SitePrice reading={reading} />
      <ExtraCharges reading={reading} />
      <Verdict comparison={compareSiteToBeds24(reading, quote)} channel={reading.channel} />
      {reading.message && <p className="m-0! text-sm text-[var(--htxt-2)]">{reading.message}</p>}
      <Offers reading={reading} />
      {reading.status === 'not_configured' && (
        <button type="button" className={linkButton} onClick={onOpenSettings} data-testid={`channel-configure-${reading.channel}`}>
          הגדרת הקישור
        </button>
      )}
    </div>
  )
}

function ReadingSkeleton({ isBrowserRead }: { isBrowserRead: boolean }) {
  return (
    <div className="flex flex-col gap-3" role="status">
      <div className="h-10 w-32 animate-pulse rounded-md bg-slate-100" />
      <p className="m-0! text-sm text-[var(--htxt-3)]">
        {isBrowserRead ? 'פותחים את עמוד הנכס באתר וקוראים את המחיר. זה נמשך כמה שניות.' : 'טוענים את נתוני האתר…'}
      </p>
    </div>
  )
}

function ReadingFooter({ state }: { state: ChannelReadingState }) {
  const { reading, isReading } = state
  return (
    <Card.Footer className="flex-wrap justify-between text-xs text-[var(--htxt-3)]">
      <span>
        {reading
          ? `${SOURCE_LABELS[reading.source]} · ${formatClock(reading.readAt)}${reading.durationMs >= 1000 ? ` · ${Math.round(reading.durationMs / 1000)} שניות` : ''}`
          : '\u00a0'}
      </span>
      <span className="flex items-center gap-3">
        {reading?.url && (
          <a href={reading.url} target="_blank" rel="noopener noreferrer" className={linkButton} data-testid={`channel-link-${state.channel}`}>
            <ExternalLink className="size-3.5" aria-hidden /> פתיחת העמוד
          </a>
        )}
        <button type="button" className={linkButton} disabled={isReading} onClick={state.reread} data-testid={`channel-reread-${state.channel}`}>
          <RefreshCw className={`size-3.5 ${isReading ? 'animate-spin' : ''}`} aria-hidden /> קריאה מחדש
        </button>
      </span>
    </Card.Footer>
  )
}

export function ChannelResultCard({ state, quote, onOpenSettings }: ChannelResultCardProps) {
  const { channel, reading, isReading, error } = state

  return (
    <Card shadow className="flex flex-col">
      <Card.Header className="flex items-center justify-between gap-2">
        <span className="text-base font-semibold">{CHANNEL_NAMES[channel]}</span>
        {!isReading && reading && (
          <Chip tone={READ_STATUS_TONES[reading.status]} testId={`channel-status-${channel}`}>
            {READ_STATUS_LABELS[reading.status]}
          </Chip>
        )}
      </Card.Header>
      <Card.Body className="flex-1">
        <div data-testid={`channel-card-${channel}`} data-status={isReading ? 'reading' : (reading?.status ?? 'idle')}>
          {isReading ? (
            <ReadingSkeleton isBrowserRead={channel !== 'direct'} />
          ) : error ? (
            <p className="m-0! text-sm text-rose-700">{error}</p>
          ) : (
            reading && <ReadingDetails reading={reading} quote={quote} onOpenSettings={onOpenSettings} />
          )}
        </div>
      </Card.Body>
      <ReadingFooter state={state} />
    </Card>
  )
}
