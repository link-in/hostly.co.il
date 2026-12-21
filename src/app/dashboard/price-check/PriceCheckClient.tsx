'use client'

import { useEffect, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Globe, SlidersHorizontal } from 'lucide-react'
import { toast, Toaster } from 'sonner'
import DashboardHeader from '@/components/DashboardHeader'
import DashboardLoader from '@/components/DashboardLoader'
import { Button, PageHeader } from '@/components/ui'
import { EMPTY_RANGE, selectStayDate, type StayRange } from '@/lib/landingBuilder/dateRange'
import type { ChannelLinks } from '@/lib/priceCheck/channelTargets'
import { isPastDay } from '@/lib/priceCheck/client/calendarDay'
import { DEFAULT_ADULTS, DEFAULT_CHILDREN, initialStayFromParams, todayIso, toStayQuery } from '@/lib/priceCheck/client/initialStay'
import type { StayQuery } from '@/lib/priceCheck/stay'
import { useSelectedRoom } from '@/lib/rooms/RoomContext'
import RoomTabs from '../components/RoomTabs'
import { ChannelUrlSettings } from './components/ChannelUrlSettings'
import { PriceCheckResults } from './components/PriceCheckResults'
import { StayPicker } from './components/StayPicker'
import { PriceCheckQueryProvider } from './PriceCheckQueryProvider'
import { useChannelSettings, usePriceCalendar, usePriceCheckRun, useSaveChannelSettings } from './usePriceCheck'

/** A check belongs to the room it was made for; switching rooms clears it. */
interface SubmittedCheck {
  roomId: string
  stay: StayQuery
}

function PriceCheckPage() {
  const { data: session, status } = useSession()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { selectedRoomId, isLoading: roomsLoading } = useSelectedRoom()

  const [today] = useState(() => todayIso())
  const [initial] = useState(() => initialStayFromParams(searchParams, today))
  const [range, setRange] = useState<StayRange>(initial.range)
  const [adults, setAdults] = useState(DEFAULT_ADULTS)
  const [childrenCount, setChildrenCount] = useState(DEFAULT_CHILDREN)
  const [submitted, setSubmitted] = useState<SubmittedCheck | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const autoRunDone = useRef(false)

  const ready = status === 'authenticated' && !roomsLoading
  const roomId = selectedRoomId || undefined
  const draftStay = toStayQuery(range, adults, childrenCount)
  const activeStay = submitted && submitted.roomId === selectedRoomId ? submitted.stay : null

  const calendar = usePriceCalendar(roomId, ready)
  const settings = useChannelSettings(roomId, ready)
  const saveSettings = useSaveChannelSettings(roomId)
  const run = usePriceCheckRun(roomId, ready ? activeStay : null)

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/')
  }, [status, router])

  // A link from the price calendar (`auto=true`) runs the check once, when the room is known.
  useEffect(() => {
    if (!ready || autoRunDone.current) return
    autoRunDone.current = true
    const stay = initial.autoRun ? toStayQuery(initial.range, DEFAULT_ADULTS, DEFAULT_CHILDREN) : null
    if (stay) setSubmitted({ roomId: selectedRoomId, stay })
  }, [ready, initial, selectedRoomId])

  if (status === 'loading') return <DashboardLoader variant="fullscreen" label="טוען בדיקת מחיר…" />
  if (!session) return null

  const submit = () => {
    if (!draftStay) return
    const isSameCheck = activeStay !== null && JSON.stringify(activeStay) === JSON.stringify(draftStay)
    if (isSameCheck) run.rerunAll()
    else setSubmitted({ roomId: selectedRoomId, stay: draftStay })
  }

  const saveLinks = (links: ChannelLinks) =>
    saveSettings.mutate(links, {
      onSuccess: () => {
        toast.success('הקישורים נשמרו')
        setSettingsOpen(false)
      },
    })

  return (
    <main className="price-check-page" data-testid="price-check-page" dir="rtl" style={{ minHeight: '100vh', background: 'transparent' }}>
      <Toaster position="top-center" richColors closeButton dir="rtl" />
      <div className="container py-3 py-md-4">
        <div className="mb-3 mb-md-4">
          <DashboardHeader session={session} currentPage="price-check" showLandingPageButton={true} />
        </div>
        <PageHeader
          title="בדיקת מחירים ברשת"
          subtitle="המחיר שאורח רואה ב-Airbnb, ב-Booking ובאתר הישיר, מול המחיר ב-Beds24"
          icon={<Globe size={22} />}
        />
        <RoomTabs />

        {settingsOpen && settings.data && (
          <ChannelUrlSettings
            key={selectedRoomId}
            settings={settings.data}
            isSaving={saveSettings.isPending}
            error={saveSettings.error instanceof Error ? saveSettings.error.message : null}
            onSave={saveLinks}
            onClose={() => setSettingsOpen(false)}
          />
        )}

        <StayPicker
          today={today}
          range={range}
          adults={adults}
          childrenCount={childrenCount}
          rates={calendar.rates}
          isCalendarLoading={calendar.isLoading}
          calendarFailed={calendar.isError}
          canSubmit={ready && draftStay !== null}
          isRunning={run.isRunning}
          headerAction={
            <Button
              type="button"
              variant="outline"
              size="sm"
              iconStart={<SlidersHorizontal size={14} />}
              disabled={!settings.data}
              onClick={() => setSettingsOpen((open) => !open)}
              data-testid="channel-settings-toggle"
            >
              קישורי ערוצים
            </Button>
          }
          onSelectDay={(iso) => setRange((current) => selectStayDate(current, iso, isPastDay(today)))}
          onClearDates={() => setRange(EMPTY_RANGE)}
          onAdultsChange={setAdults}
          onChildrenChange={setChildrenCount}
          onSubmit={submit}
        />

        {activeStay && <PriceCheckResults stay={activeStay} run={run} onOpenSettings={() => setSettingsOpen(true)} />}
      </div>
    </main>
  )
}

export default function PriceCheckClient() {
  return (
    <PriceCheckQueryProvider>
      <PriceCheckPage />
    </PriceCheckQueryProvider>
  )
}
