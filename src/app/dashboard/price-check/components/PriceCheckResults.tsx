'use client'

import { RefreshCw } from 'lucide-react'
import { compareSiteToBeds24, summarizeVerdicts } from '@/lib/priceCheck/comparison'
import { runHeadline } from '@/lib/priceCheck/client/presentation'
import type { StayQuery } from '@/lib/priceCheck/stay'
import type { PriceCheckRun } from '../usePriceCheck'
import { Beds24QuoteCard } from './Beds24QuoteCard'
import { ChannelResultCard } from './ChannelResultCard'
import { TONE_CLASSES } from './Chip'

interface PriceCheckResultsProps {
  stay: StayQuery
  run: PriceCheckRun
  onOpenSettings: () => void
}

function RunBanner({ run }: { run: PriceCheckRun }) {
  const verdicts = run.channels.map((channel) => compareSiteToBeds24(channel.reading, run.quote).verdict)
  const headline = runHeadline(summarizeVerdicts(verdicts), run.isRunning)

  return (
    <div
      className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${TONE_CLASSES[headline.tone]}`}
      data-testid="price-check-summary"
      data-tone={headline.tone}
      role="status"
    >
      <p className="m-0! text-sm font-semibold">{headline.text}</p>
      <button
        type="button"
        onClick={run.rerunAll}
        disabled={run.isRunning}
        data-testid="price-check-rerun"
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg! border border-current bg-transparent px-3 py-1 text-xs! font-medium disabled:cursor-default disabled:opacity-50"
      >
        <RefreshCw className={`size-3.5 ${run.isRunning ? 'animate-spin' : ''}`} aria-hidden /> בדיקה מחדש
      </button>
    </div>
  )
}

export function PriceCheckResults({ stay, run, onOpenSettings }: PriceCheckResultsProps) {
  return (
    <section aria-label="תוצאות הבדיקה" data-testid="price-check-results">
      <RunBanner run={run} />
      <Beds24QuoteCard stay={stay} quote={run.quote} isLoading={run.isQuoteLoading} error={run.quoteError} />
      <div className="grid gap-4 lg:grid-cols-3">
        {run.channels.map((state) => (
          <ChannelResultCard key={state.channel} state={state} quote={run.quote} onOpenSettings={onOpenSettings} />
        ))}
      </div>
    </section>
  )
}
