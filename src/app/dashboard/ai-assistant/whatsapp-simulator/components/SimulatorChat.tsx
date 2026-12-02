'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { MessageCircle, RotateCcw, SendHorizontal } from 'lucide-react'
import { Button, PageHeader } from '@/components/ui'
import type { SimulatorButton, SimulatorEntry } from '@/lib/ai-assistant/whatsapp/simulator/outbox'
import { pressSimulatorButton, readSimulator, resetSimulator, sendSimulatorText, type SimulatorResult } from '../actions'
import SimulatorBubble from './SimulatorBubble'

const POLL_INTERVAL_MS = 1500
const REPLY_WAIT_MS = 60_000

function countReplies(thread: SimulatorEntry[]): number {
  return thread.filter((entry) => entry.direction === 'out').length
}

export default function SimulatorChat({ defaultPhone }: { defaultPhone: string }) {
  const [phone, setPhone] = useState(defaultPhone)
  const [text, setText] = useState('')
  const [thread, setThread] = useState<SimulatorEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const [waitingSince, setWaitingSince] = useState<{ at: number; replies: number } | null>(null)
  const [pressed, setPressed] = useState<Set<string>>(new Set())
  const bottomRef = useRef<HTMLDivElement>(null)

  const apply = useCallback((result: SimulatorResult) => {
    if (!result.ok) {
      setError(result.error)
      return null
    }
    setError(null)
    setThread(result.thread)
    return result.thread
  }, [])

  useEffect(() => {
    if (!phone) return
    const timer = setInterval(async () => apply(await readSimulator(phone)), POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [phone, apply])

  useEffect(() => {
    if (!waitingSince) return
    if (countReplies(thread) > waitingSince.replies || Date.now() - waitingSince.at > REPLY_WAIT_MS) setWaitingSince(null)
  }, [thread, waitingSince])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [thread, waitingSince])

  const startWaiting = () => setWaitingSince({ at: Date.now(), replies: countReplies(thread) })

  const send = async (event: FormEvent) => {
    event.preventDefault()
    const body = text.trim()
    if (!body || waitingSince) return
    startWaiting()
    setText('')
    if (!apply(await sendSimulatorText(phone, body))) setWaitingSince(null)
  }

  const press = async (entryId: string, button: SimulatorButton) => {
    setPressed((previous) => new Set(previous).add(entryId))
    startWaiting()
    if (!apply(await pressSimulatorButton(phone, button))) setWaitingSince(null)
  }

  const reset = async () => {
    setPressed(new Set())
    apply(await resetSimulator(phone))
  }

  return (
    <main className="container py-3 py-md-4" dir="rtl" style={{ maxWidth: 720 }} data-testid="whatsapp-simulator">
      <PageHeader
        title="סימולטור ווטסאפ"
        subtitle="ההודעות עוברות דרך נקודת הקצה האמיתית, בפורמט של Meta ועם חתימה. התשובות מוצגות כאן במקום להישלח."
        icon={<MessageCircle size={22} />}
        actions={
          <Link href="/dashboard/ai-assistant" className="btn btn-sm btn-outline-secondary">
            לצ׳אט באתר
          </Link>
        }
      />

      <div className="d-flex align-items-end gap-2 mb-3">
        <div className="flex-grow-1">
          <label className="form-label small mb-1" htmlFor="simulator-phone">
            הטלפון של השולח
          </label>
          <input
            id="simulator-phone"
            className="form-control"
            dir="ltr"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+972501234567"
            data-testid="simulator-phone"
          />
        </div>
        <Button variant="secondary" onClick={reset} iconStart={<RotateCcw size={16} />}>
          נקה מסך
        </Button>
      </div>

      <div className="rounded-3 shadow-sm d-flex flex-column" style={{ background: '#efeae2', minHeight: '55vh' }}>
        <div className="flex-grow-1 p-3 d-flex flex-column gap-2" data-testid="simulator-thread">
          {thread.length === 0 && (
            <p className="text-center small my-auto" style={{ color: '#667781' }}>
              כתבו הודעה כאילו אתם שולחים לעוזר בווטסאפ.
            </p>
          )}
          {thread.map((entry) => (
            <SimulatorBubble
              key={entry.id}
              entry={entry}
              pressed={pressed.has(entry.id)}
              disabled={Boolean(waitingSince)}
              onPress={(button) => press(entry.id, button)}
            />
          ))}
          {waitingSince && (
            <div className="small align-self-end" style={{ color: '#667781' }} data-testid="simulator-typing">
              העוזר מקליד...
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {error && (
          <div className="alert alert-danger m-3 mb-0 py-2 small" role="alert" data-testid="simulator-error">
            {error}
          </div>
        )}

        <form className="d-flex gap-2 p-2" onSubmit={send}>
          <input
            className="form-control rounded-pill"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="הודעה"
            aria-label="הודעה"
            data-testid="simulator-input"
          />
          <Button
            type="submit"
            variant="success"
            disabled={!text.trim() || Boolean(waitingSince) || !phone.trim()}
            iconStart={<SendHorizontal size={18} style={{ transform: 'scaleX(-1)' }} />}
            aria-label="שלח"
            data-testid="simulator-send"
          />
        </form>
      </div>
    </main>
  )
}
