import type { SimulatorButton, SimulatorEntry } from '@/lib/ai-assistant/whatsapp/simulator/outbox'

interface SimulatorBubbleProps {
  entry: SimulatorEntry
  pressed: boolean
  disabled: boolean
  onPress: (button: SimulatorButton) => void
}

const timeFormatter = new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' })

export default function SimulatorBubble({ entry, pressed, disabled, onPress }: SimulatorBubbleProps) {
  const isOwner = entry.direction === 'in'

  return (
    <div className={`d-flex flex-column ${isOwner ? 'align-items-start' : 'align-items-end'}`} data-testid={`simulator-entry-${entry.direction}`}>
      <div
        className="px-3 py-2 rounded-3 shadow-sm"
        style={{ maxWidth: '80%', whiteSpace: 'pre-wrap', background: isOwner ? '#d9fdd3' : '#ffffff', color: '#111b21' }}
      >
        {entry.text}
        <div className="text-start mt-1" style={{ fontSize: '0.7rem', color: '#667781' }}>
          {timeFormatter.format(new Date(entry.at))}
        </div>
      </div>
      {entry.buttons.length > 0 && (
        <div className="d-flex gap-2 mt-1" style={{ maxWidth: '80%' }}>
          {entry.buttons.map((button) => (
            <button
              key={button.id}
              type="button"
              className="btn btn-light btn-sm flex-fill shadow-sm fw-semibold"
              style={{ color: '#008069' }}
              disabled={pressed || disabled}
              onClick={() => onPress(button)}
              data-testid="simulator-reply-button"
            >
              {button.title}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
