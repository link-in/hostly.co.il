'use client'

import { useState } from 'react'
import { addMonths, format, isBefore, parseISO, startOfMonth } from 'date-fns'
import { he } from 'date-fns/locale'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { NightlyRates } from '@/lib/landingBuilder/availability/nightlyRates'
import { buildMonthGrid, type CalendarDay } from '@/lib/landingBuilder/calendarGrid'
import type { StayRange } from '@/lib/landingBuilder/dateRange'
import { dayFacts, dayRole, type DayFacts, type DayRole } from '@/lib/priceCheck/client/calendarDay'

const WEEKDAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳']

const ROLE_CLASSES: Record<DayRole, string> = {
  past: 'cursor-default bg-transparent text-slate-300',
  check_in: 'rounded-s-xl! bg-[var(--hb)] font-semibold text-white shadow-sm',
  check_out: 'rounded-e-xl! bg-[var(--hb)] font-semibold text-white shadow-sm',
  in_stay: 'bg-[var(--hb-100)] text-[var(--htxt-1)]',
  preview: 'bg-[var(--hb-50)] text-[var(--htxt-1)]',
  idle: 'rounded-xl! bg-transparent text-[var(--htxt-1)] hover:bg-slate-100',
}

const ROLE_NAMES: Partial<Record<DayRole, string>> = { check_in: 'תאריך כניסה', check_out: 'תאריך יציאה' }

interface StayRangeCalendarProps {
  today: string
  range: StayRange
  rates: NightlyRates
  isLoading: boolean
  onSelectDay: (iso: string) => void
}

function dayDescription(day: CalendarDay, role: DayRole, facts: DayFacts): string {
  return [
    format(parseISO(day.iso), 'EEEE, d בMMMM yyyy', { locale: he }),
    ROLE_NAMES[role],
    facts.price !== null ? `${facts.price} שקלים ללילה` : null,
    facts.closed ? 'סגור או תפוס' : null,
    facts.minStay !== null ? `מינימום ${facts.minStay} לילות` : null,
  ]
    .filter(Boolean)
    .join(', ')
}

interface DayCellProps {
  day: CalendarDay
  role: DayRole
  facts: DayFacts
  onSelect: (iso: string) => void
  onHover: (iso: string | null) => void
}

function DayCell({ day, role, facts, onSelect, onHover }: DayCellProps) {
  const isEndpoint = role === 'check_in' || role === 'check_out'
  const muted = facts.closed && !isEndpoint && role !== 'past'

  return (
    <button
      type="button"
      disabled={role === 'past'}
      aria-label={dayDescription(day, role, facts)}
      aria-pressed={isEndpoint}
      data-testid={`stay-day-${day.iso}`}
      data-role={role}
      onClick={() => onSelect(day.iso)}
      onMouseEnter={() => onHover(day.iso)}
      onFocus={() => onHover(day.iso)}
      className={`relative flex h-14 flex-col items-center justify-center gap-0.5 border-0 p-0 text-sm! transition-colors focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--hb)] ${ROLE_CLASSES[role]}`}
    >
      {facts.minStay !== null && role !== 'past' && (
        <span className={`absolute start-1 top-0.5 text-[9px] leading-none font-medium ${isEndpoint ? 'text-white/80' : 'text-[var(--hb)]'}`} dir="ltr" aria-hidden>
          {facts.minStay}+
        </span>
      )}
      <span className={`leading-none ${muted ? 'text-slate-400 line-through' : ''}`}>{day.dayOfMonth}</span>
      {role !== 'past' && (
        <span className={`text-[10px] leading-none tabular-nums ${isEndpoint ? 'text-white/85' : muted ? 'text-slate-300' : 'text-[var(--htxt-3)]'}`} dir="ltr">
          {facts.closed ? 'סגור' : (facts.price ?? '\u00a0')}
        </span>
      )}
    </button>
  )
}

interface MonthGridProps extends Pick<StayRangeCalendarProps, 'today' | 'range' | 'rates' | 'onSelectDay'> {
  month: Date
  hovered: string | null
  onHover: (iso: string | null) => void
  className?: string
}

function MonthGrid({ month, today, range, rates, hovered, onSelectDay, onHover, className = '' }: MonthGridProps) {
  return (
    <div className={className} data-testid={`stay-month-${format(month, 'yyyy-MM')}`}>
      <p className="mb-2! text-center text-sm font-semibold text-[var(--htxt-1)]">{format(month, 'LLLL yyyy', { locale: he })}</p>
      <div className="grid grid-cols-7 text-center text-[11px] font-medium text-[var(--htxt-3)]">
        {WEEKDAYS.map((weekday) => (
          <span key={weekday} className="py-1">
            {weekday}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {buildMonthGrid(month).map((day) =>
          day.inMonth ? (
            <DayCell
              key={day.iso}
              day={day}
              role={dayRole(day.iso, { today, range, hovered })}
              facts={dayFacts(rates, day.iso)}
              onSelect={onSelectDay}
              onHover={onHover}
            />
          ) : (
            <span key={day.iso} aria-hidden />
          ),
        )}
      </div>
    </div>
  )
}

function Legend() {
  return (
    <ul className="m-0! mt-3! flex list-none flex-wrap items-center gap-x-4 gap-y-1 p-0! text-xs text-[var(--htxt-3)]">
      <li className="flex items-center gap-1.5">
        <span className="inline-block size-3 rounded bg-[var(--hb)]" aria-hidden /> כניסה ויציאה
      </li>
      <li className="flex items-center gap-1.5">
        <span className="text-slate-400 line-through">12</span> לילה סגור או תפוס
      </li>
      <li className="flex items-center gap-1.5">
        <span className="font-medium text-[var(--hb)]" dir="ltr">2+</span> מינימום לילות
      </li>
      <li>המספר מתחת לתאריך: מחיר ללילה בשקלים</li>
    </ul>
  )
}

const navButton =
  'grid size-9 cursor-pointer place-items-center rounded-full! border border-[var(--hborder)] bg-white text-[var(--htxt-2)] hover:bg-slate-50 disabled:cursor-default disabled:opacity-30'

export function StayRangeCalendar({ today, range, rates, isLoading, onSelectDay }: StayRangeCalendarProps) {
  const [month, setMonth] = useState(() => startOfMonth(parseISO(range.checkIn ?? today)))
  const [hovered, setHovered] = useState<string | null>(null)
  const canGoBack = isBefore(startOfMonth(parseISO(today)), month)
  const shared = { today, range, rates, hovered, onSelectDay, onHover: setHovered }

  return (
    <div data-testid="stay-calendar" onMouseLeave={() => setHovered(null)}>
      <div className="mb-1 flex items-center justify-between">
        <button type="button" aria-label="החודש הקודם" disabled={!canGoBack} onClick={() => setMonth(addMonths(month, -1))} className={navButton} data-testid="stay-calendar-prev">
          <ChevronRight className="size-4" aria-hidden />
        </button>
        {isLoading && <span className="text-xs text-[var(--htxt-3)]">טוענים מחירים וזמינות…</span>}
        <button type="button" aria-label="החודש הבא" onClick={() => setMonth(addMonths(month, 1))} className={navButton} data-testid="stay-calendar-next">
          <ChevronLeft className="size-4" aria-hidden />
        </button>
      </div>
      <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
        <MonthGrid month={month} {...shared} />
        <MonthGrid month={addMonths(month, 1)} {...shared} className="hidden md:block" />
      </div>
      <Legend />
    </div>
  )
}
