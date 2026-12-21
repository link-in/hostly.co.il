'use client'

import { Database, RefreshCw } from 'lucide-react'
import { Card } from '@/components/ui'
import {
  formatClock,
  formatDay,
  formatShekels,
  guestsLabel,
  nightsLabel,
  QUOTE_STATUS_LABELS,
  QUOTE_STATUS_TONES,
} from '@/lib/priceCheck/client/presentation'
import { stayNights, type StayQuery } from '@/lib/priceCheck/stay'
import type { Beds24Night, Beds24Quote } from '@/lib/priceCheck/types'
import { Chip } from './Chip'

interface Beds24QuoteCardProps {
  stay: StayQuery
  quote: Beds24Quote | undefined
  isLoading: boolean
  error: string | null
}

/** Bootstrap's table reset outranks plain utilities, hence the important marks. */
const ROW = 'border-t! border-[var(--hborder-light)]!'

function NightRow({ night }: { night: Beds24Night }) {
  return (
    <tr className={ROW}>
      <td className="py-1.5 text-[var(--htxt-1)]">{formatDay(night.date)}</td>
      <td className="py-1.5 text-[var(--htxt-3)]">
        {!night.available ? 'סגור או תפוס' : night.minStay > 1 ? `מינימום ${night.minStay} לילות` : ''}
      </td>
      <td className="py-1.5 text-end tabular-nums text-[var(--htxt-1)]">{night.price === null ? 'אין מחיר' : formatShekels(night.price)}</td>
    </tr>
  )
}

function Breakdown({ quote }: { quote: Beds24Quote }) {
  if (quote.nights.length === 0) return null
  return (
    <table className="m-0! w-full self-start text-sm" data-testid="beds24-breakdown">
      <tbody>
        {quote.nights.map((night) => (
          <NightRow key={night.date} night={night} />
        ))}
        {quote.guestSupplement !== null && quote.guestSupplement !== 0 && (
          <tr className={ROW}>
            <td className="py-1.5 text-[var(--htxt-1)]" colSpan={2}>
              תוספת לפי מספר האורחים
            </td>
            <td className="py-1.5 text-end tabular-nums text-[var(--htxt-1)]">{formatShekels(quote.guestSupplement)}</td>
          </tr>
        )}
      </tbody>
    </table>
  )
}

function Headline({ quote, isLoading }: Pick<Beds24QuoteCardProps, 'quote' | 'isLoading'>) {
  if (isLoading || !quote) return <div className="h-10 w-40 animate-pulse rounded-md bg-slate-100" aria-label="טוענים את המחיר מ-Beds24" />
  return (
    <p className="m-0! text-3xl font-bold tabular-nums text-[var(--htxt-1)]" data-testid="beds24-total">
      {quote.total === null ? '—' : formatShekels(quote.total)}
    </p>
  )
}

export function Beds24QuoteCard({ stay, quote, isLoading, error }: Beds24QuoteCardProps) {
  return (
    <Card shadow className="mb-4">
      <Card.Header className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-base font-semibold">
          <Database className="size-[18px] text-[var(--hb)]" aria-hidden />
          המחיר ב-Beds24
        </span>
        {isLoading ? (
          <span className="flex items-center gap-1.5 text-xs text-[var(--htxt-3)]">
            <RefreshCw className="size-3.5 animate-spin" aria-hidden /> קוראים מ-Beds24…
          </span>
        ) : (
          quote && (
            <Chip tone={QUOTE_STATUS_TONES[quote.status]} testId="beds24-status">
              {QUOTE_STATUS_LABELS[quote.status]}
            </Chip>
          )
        )}
      </Card.Header>
      <Card.Body className="grid gap-5 md:grid-cols-[16rem_minmax(0,1fr)]">
        <div data-testid="beds24-quote">
          <Headline quote={quote} isLoading={isLoading} />
          <p className="mt-1! mb-0! text-sm text-[var(--htxt-2)]">
            {formatDay(stay.checkIn)} עד {formatDay(stay.checkOut)}
          </p>
          <p className="m-0! text-sm text-[var(--htxt-2)]">
            {nightsLabel(stayNights(stay).length)} · {guestsLabel(stay.adults, stay.children)}
          </p>
          {error && <p className="mt-2! mb-0! text-sm text-rose-700">{error}</p>}
          {quote?.message && <p className="mt-2! mb-0! text-sm text-amber-800">{quote.message}</p>}
          {quote && (
            <p className="mt-2! mb-0! text-xs text-[var(--htxt-3)]">
              המחיר ש-Beds24 נותן לשהייה ולמספר האורחים, בלי מכפיל. נקרא בשעה {formatClock(quote.checkedAt)}.
            </p>
          )}
        </div>
        {quote && <Breakdown quote={quote} />}
      </Card.Body>
    </Card>
  )
}
