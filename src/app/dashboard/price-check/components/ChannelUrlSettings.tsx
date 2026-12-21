'use client'

import { useState } from 'react'
import { Link2, X } from 'lucide-react'
import { Button, Card } from '@/components/ui'
import type { ChannelLinks } from '@/lib/priceCheck/channelTargets'
import type { ChannelId, ChannelSettings } from '@/lib/priceCheck/types'
import { Chip } from './Chip'

interface ChannelUrlSettingsProps {
  settings: ChannelSettings
  isSaving: boolean
  error: string | null
  onSave: (links: ChannelLinks) => void
  onClose: () => void
}

interface FieldCopy {
  label: string
  placeholder: string
  help: string
}

const FIELDS: Record<ChannelId, FieldCopy> = {
  airbnb: {
    label: 'Airbnb',
    placeholder: 'https://www.airbnb.com/rooms/…',
    help: 'כתובת עמוד הנכס ב-Airbnb, או מספר המודעה.',
  },
  booking: {
    label: 'Booking.com',
    placeholder: 'https://www.booking.com/hotel/il/….html',
    help: 'הכתובת המלאה של עמוד הנכס ב-Booking, כפי שהיא מופיעה בדפדפן. שם הנכס לבדו אינו מספיק.',
  },
  direct: {
    label: 'האתר הישיר',
    placeholder: 'my-place.co.il',
    help: 'כתובת אתר ההזמנות הישיר של הנכס.',
  },
}

const CHANNEL_ORDER: ChannelId[] = ['airbnb', 'booking', 'direct']

interface LinkFieldProps {
  channel: ChannelId
  value: string
  isUsable: boolean
  isAutoDetected: boolean
  onChange: (value: string) => void
}

function LinkField({ channel, value, isUsable, isAutoDetected, onChange }: LinkFieldProps) {
  const copy = FIELDS[channel]
  const inputId = `${channel}-url-input`
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="m-0 text-sm font-semibold text-[var(--htxt-1)]">
          {copy.label}
        </label>
        {isAutoDetected ? <Chip tone="neutral">זוהה אוטומטית</Chip> : !isUsable && <Chip tone="warn">חסר קישור</Chip>}
      </div>
      <input
        id={inputId}
        data-testid={inputId}
        type="text"
        inputMode="url"
        dir="ltr"
        value={value}
        placeholder={copy.placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-lg border border-[var(--hborder)] bg-white px-3 py-2 text-sm! text-[var(--htxt-1)] placeholder:text-slate-400 focus:border-[var(--hb)] focus:outline-none"
      />
      <p className="mt-1! mb-0! text-xs text-[var(--htxt-3)]">{copy.help}</p>
    </div>
  )
}

export function ChannelUrlSettings({ settings, isSaving, error, onSave, onClose }: ChannelUrlSettingsProps) {
  const [links, setLinks] = useState<ChannelLinks>(settings.urls)
  const setLink = (channel: ChannelId) => (value: string) => setLinks((current) => ({ ...current, [channel]: value }))

  return (
    <Card shadow className="mb-4">
      <Card.Header className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-base font-semibold">
          <Link2 className="size-[18px] text-[var(--hb)]" aria-hidden />
          קישורי הנכס בערוצים
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="סגירת ההגדרות"
          className="grid size-8 cursor-pointer place-items-center rounded-lg! border-0 bg-transparent text-[var(--htxt-3)] hover:bg-slate-100"
        >
          <X className="size-4" aria-hidden />
        </button>
      </Card.Header>
      <Card.Body>
        <div className="grid gap-4 md:grid-cols-3" data-testid="channel-url-settings-card">
          {CHANNEL_ORDER.map((channel) => (
            <LinkField
              key={channel}
              channel={channel}
              value={links[channel]}
              isUsable={settings.configured[channel]}
              isAutoDetected={settings.isAutoDetected[channel] && links[channel] === settings.urls[channel]}
              onChange={setLink(channel)}
            />
          ))}
        </div>
        <p className="mt-3! mb-0! text-xs text-[var(--htxt-3)]">
          הקורא פותח רק את עמוד הנכס באתר של הערוץ עצמו, בלי התחברות לחשבון ובלי לשנות שם דבר.
        </p>
        {error && (
          <p className="mt-2! mb-0! text-sm text-rose-700" role="alert" data-testid="channel-url-error">
            {error}
          </p>
        )}
      </Card.Body>
      <Card.Footer className="justify-end">
        <Button type="button" variant="ghost" onClick={onClose}>
          ביטול
        </Button>
        <Button type="button" variant="primary" loading={isSaving} onClick={() => onSave(links)} data-testid="save-urls-btn">
          שמירת הקישורים
        </Button>
      </Card.Footer>
    </Card>
  )
}
