'use client'

import type { ReactNode } from 'react'
import { Baby, CalendarDays, Search, Users, X } from 'lucide-react'
import { Button, Card, NumberStepper } from '@/components/ui'
import type { NightlyRates } from '@/lib/landingBuilder/availability/nightlyRates'
import type { StayRange } from '@/lib/landingBuilder/dateRange'
import { outlineStay, type StayOutline } from '@/lib/priceCheck/client/calendarDay'
import { formatDay, formatShekels, nightsLabel } from '@/lib/priceCheck/client/presentation'
import { MAX_ADULTS, MAX_CHILDREN } from '@/lib/priceCheck/stay'
import { StayRangeCalendar } from './StayRangeCalendar'

export interface StayPickerProps {
  today: string
  range: StayRange
  adults: number
  childrenCount: number
  rates: NightlyRates
  isCalendarLoading: boolean
  calendarFailed: boolean
  canSubmit: boolean
  isRunning: boolean
  /** Shown at the end of the card header. */
  headerAction?: ReactNode
  onSelectDay: (iso: string) => void
  onClearDates: () => void
  onAdultsChange: (value: number) => void
  onChildrenChange: (value: number) => void
  onSubmit: () => void
}

function DateBox({ label, iso, testId }: { label: string; iso: string | null; testId: string }) {
  return (
    <div className="min-w-0 flex-1 rounded-lg border border-[var(--hborder)] bg-white px-3 py-2" data-testid={testId}>
      <p className="m-0! text-[11px] text-[var(--htxt-3)]">{label}</p>
      <p className={`m-0! truncate text-sm font-semibold ${iso ? 'text-[var(--htxt-1)]' : 'text-[var(--htxt-3)]'}`}>
        {iso ? formatDay(iso) : 'בחרו בלוח'}
      </p>
    </div>
  )
}

function StayNotes({ outline }: { outline: StayOutline }) {
  const notes = [
    outline.belowMinStay ? `מינימום השהייה בתאריכים האלה הוא ${outline.minStay} לילות.` : null,
    outline.hasClosedNight ? 'בשהייה יש לילה סגור או תפוס.' : null,
  ].filter((note): note is string => note !== null)
  if (notes.length === 0) return null

  return (
    <p className="m-0! rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="stay-notes">
      {notes.join(' ')} אפשר לבדוק בכל זאת, כדי לראות שגם האתרים אינם מציעים את השהייה.
    </p>
  )
}

function StaySummary({ range, outline, onClear }: { range: StayRange; outline: StayOutline | null; onClear: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-stretch gap-2">
        <DateBox label="כניסה" iso={range.checkIn} testId="stay-check-in" />
        <DateBox label="יציאה" iso={range.checkOut} testId="stay-check-out" />
        {range.checkIn && (
          <button
            type="button"
            onClick={onClear}
            aria-label="ניקוי התאריכים"
            data-testid="stay-clear"
            className="grid w-10 shrink-0 cursor-pointer place-items-center rounded-lg! border border-[var(--hborder)] bg-white text-[var(--htxt-3)] hover:bg-slate-50"
          >
            <X className="size-4" aria-hidden />
          </button>
        )}
      </div>
      {outline && (
        <p className="m-0! text-sm text-[var(--htxt-2)]" data-testid="stay-outline">
          {nightsLabel(outline.nights)}
          {outline.nightlyTotal !== null && ` · ${formatShekels(outline.nightlyTotal)} לפי מחירי הלילות, לפני תוספת אורחים`}
        </p>
      )}
      {outline && <StayNotes outline={outline} />}
    </div>
  )
}

export function StayPicker(props: StayPickerProps) {
  const { today, range, rates, adults, childrenCount, canSubmit, isRunning } = props
  const outline = outlineStay(rates, range)

  return (
    <Card shadow className="mb-4">
      <Card.Header className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-base font-semibold">
          <CalendarDays className="size-[18px] text-[var(--hb)]" aria-hidden />
          תאריכים ואורחים לבדיקה
        </span>
        {props.headerAction}
      </Card.Header>
      <Card.Body className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div data-testid="price-check-form-card">
          <StayRangeCalendar
            today={today}
            range={range}
            rates={rates}
            isLoading={props.isCalendarLoading}
            onSelectDay={props.onSelectDay}
          />
          {props.calendarFailed && (
            <p className="mt-2! mb-0! text-xs text-amber-700">המחירים לא נטענו ללוח. אפשר לבחור תאריכים ולבדוק כרגיל.</p>
          )}
        </div>
        <div className="flex flex-col gap-4">
          <StaySummary range={range} outline={outline} onClear={props.onClearDates} />
          <NumberStepper
            id="adults-input"
            name="adults"
            label="מבוגרים"
            icon={<Users size={16} />}
            value={adults}
            min={1}
            max={MAX_ADULTS}
            onChange={props.onAdultsChange}
            testId="adults"
          />
          <NumberStepper
            id="children-input"
            name="children"
            label="ילדים"
            icon={<Baby size={16} />}
            value={childrenCount}
            min={0}
            max={MAX_CHILDREN}
            onChange={props.onChildrenChange}
            testId="children"
          />
          <Button
            type="button"
            variant="primary"
            size="lg"
            className="w-full justify-center"
            disabled={!canSubmit}
            loading={isRunning}
            iconStart={<Search size={16} />}
            onClick={props.onSubmit}
            data-testid="price-check-submit-btn"
          >
            {isRunning ? 'קוראים מהאתרים…' : 'בדיקת המחיר באתרים'}
          </Button>
          {!canSubmit && !isRunning && (
            <p className="m-0! text-center text-xs text-[var(--htxt-3)]">בחרו תאריך כניסה ותאריך יציאה בלוח.</p>
          )}
        </div>
      </Card.Body>
    </Card>
  )
}
