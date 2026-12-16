'use client'

import React, { useState, useCallback } from 'react'
import { Phone, Pencil, X, Map, Plane, Home, Hotel, Globe, Bird, FileText, BellRing, BellOff, ExternalLink } from 'lucide-react'
import { Icon } from '@iconify/react'
import type { Reservation } from '@/lib/dashboard/types'
import { NewReservationBadge } from '../reservations/components/ReservationBadges'
import { formatCurrency, formatDate, formatStatus } from '@/lib/dashboard/utils'
import { isAwaitingApprovalStatus, countsTowardRevenue } from '@/lib/dashboard/reservationStatus'
import { normalizePhoneNumber, formatPhoneForDisplay } from '@/lib/utils/phoneFormatter'

/**
 * Call + WhatsApp icon-only buttons for a guest phone number — shared by the
 * mobile and desktop reservation-detail views. No number is shown, just large
 * (40px) circular tap targets, sized for comfortable use on a phone screen.
 *
 * Call uses brand purple (`#7133D9`) to match the light dashboard; WhatsApp
 * keeps the official green. Do not reuse the old pink accent (`#f093fb`).
 */
const PhoneActions = ({ phone }: { phone: string }) => {
  const normalized = normalizePhoneNumber(phone)
  const whatsappUrl = `https://wa.me/${normalized.replace('+', '')}`
  const displayPhone = formatPhoneForDisplay(phone)

  const buttonStyle: React.CSSProperties = {
    width: '40px',
    height: '40px',
    borderRadius: '50%',
    color: '#fff',
    flexShrink: 0,
  }

  return (
    <span className="d-inline-flex align-items-center gap-2">
      <a
        href={`tel:${normalized}`}
        className="d-inline-flex align-items-center justify-content-center"
        data-testid="reservation-call-button"
        style={{ ...buttonStyle, background: '#7133D9' }}
        onClick={(e) => e.stopPropagation()}
        aria-label={`התקשר ל-${displayPhone}`}
        title={`התקשר ל-${displayPhone}`}
      >
        <Phone size={20} />
      </a>
      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="d-inline-flex align-items-center justify-content-center"
        style={{ ...buttonStyle, background: '#25D366' }}
        onClick={(e) => e.stopPropagation()}
        aria-label={`שלח הודעה בוואטסאפ ל-${displayPhone}`}
        title="שלח הודעה בוואטסאפ"
      >
        <Icon icon="mdi:whatsapp" style={{ fontSize: '22px' }} />
      </a>
    </span>
  )
}

// Reservation-specific accents (shared table shell lives in dashboard-surfaces.css)
const styles = `
  .dashboard-table-scroll-container tbody tr.current-stay-reservation {
    background: rgba(16, 185, 129, 0.07) !important;
    box-shadow: none !important;
  }
  .dashboard-table-scroll-container tbody tr.current-stay-reservation:hover {
    background: rgba(16, 185, 129, 0.12) !important;
    box-shadow: none !important;
  }
  .dashboard-table-scroll-container tbody tr.current-stay-reservation td {
    background: transparent !important;
    color: #065F46 !important;
  }
  .current-stay-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    background: rgba(16, 185, 129, 0.15);
    border: 1px solid rgba(16, 185, 129, 0.4);
    color: #065F46;
    font-size: 0.68rem;
    font-weight: 600;
    letter-spacing: 0.01em;
    padding: 0.12rem 0.45rem;
    border-radius: 999px;
    white-space: nowrap;
    line-height: 1.2;
  }
  .current-stay-badge::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #10b981;
    box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.2);
    flex-shrink: 0;
  }

  /* Mobile stacked list styles - Light theme */
  .reservation-list-item {
    background: #ffffff;
    border: 1px solid #E4EAF0;
    border-radius: 12px;
    margin-bottom: 10px;
    padding: 14px 16px;
    box-shadow: 0 1px 4px rgba(0,0,0,0.06);
    transition: all 0.15s;
    cursor: pointer;
  }
  .reservation-list-item:hover {
    box-shadow: 0 4px 12px rgba(113, 51, 217, 0.1);
    border-color: #C4B5FD;
    transform: translateY(-1px);
  }
  .reservation-list-item.expanded {
    border-color: #7133D9;
    box-shadow: 0 4px 16px rgba(113, 51, 217, 0.12);
  }
  .reservation-list-item.current-stay {
    background: #F0FDF4;
    border-color: rgba(16, 185, 129, 0.4);
  }
  .reservation-avatar {
    width: 44px;
    height: 44px;
    border-radius: 10px;
    background: #EFEBFF;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #7133D9;
    font-weight: 600;
    font-size: 18px;
    flex-shrink: 0;
    border: 1px solid #E7E1FF;
  }
  .reservation-details-card {
    background: #F8FAFB;
    border-radius: 10px;
    padding: 14px;
    margin-top: 14px;
    border: 1px solid #E4EAF0;
  }
  .reservation-detail-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 10px 0;
    border-bottom: 1px solid #F2F6FA;
  }
  .reservation-detail-row:last-child {
    border-bottom: none;
  }
  .reservation-detail-label {
    color: #6C7884;
    font-size: 0.85rem;
    font-weight: 500;
  }
  .reservation-detail-value {
    color: #2F3133;
    font-size: 0.875rem;
    text-align: left;
  }
`

const getStatusClass = (status: Reservation['status']) => {
  switch (status) {
    case 'confirmed':
      return 'bg-success'
    case 'pending':
      return 'bg-warning text-dark'
    case 'request':
      return 'bg-warning text-dark'
    case 'inquiry':
      return 'bg-warning text-dark'
    case 'cancelled':
      return 'bg-secondary'
    default:
      return 'bg-light text-dark'
  }
}

type ReservationsTableProps = {
  reservations: Reservation[]
  onReservationViewed?: (reservationId: string) => void
  onEditReservation?: (reservation: Reservation) => void
  onDeleteReservation?: (reservation: Reservation) => void
  onIssueReceipt?: (reservation: Reservation) => void
  /** Booking IDs that already have a successfully issued receipt */
  receiptIssuedBookingIds?: Set<string>
}

const ReservationsTable = ({
  reservations,
  onReservationViewed,
  onEditReservation,
  onDeleteReservation,
  onIssueReceipt,
  receiptIssuedBookingIds,
}: ReservationsTableProps) => {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [mobileVisibleCount, setMobileVisibleCount] = useState(6)
  const [viewedReservations, setViewedReservations] = useState<Set<string>>(new Set())
  // arrival-message skip state: bookingId -> 'skipped_manual' | 'sent' | 'failed' | null
  const [skipStatuses, setSkipStatuses] = useState<Record<string, string | null>>({})
  const [skipLoading, setSkipLoading] = useState<Record<string, boolean>>({})

  if (!reservations.length) {
    return <div className="text-muted">אין הזמנות להצגה כרגע.</div>
  }

  // Current in-house stay: checked in today or earlier, checkout still in the future
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const currentStayIds = new Set(
    reservations
      .filter((r) => {
        if (r.status === 'cancelled') return false
        const checkInDate = new Date(r.checkIn)
        const checkOutDate = new Date(r.checkOut)
        checkInDate.setHours(0, 0, 0, 0)
        checkOutDate.setHours(0, 0, 0, 0)
        return checkInDate.getTime() <= today.getTime() && checkOutDate.getTime() > today.getTime()
      })
      .map((r) => r.id)
  )

  const toggleExpanded = (id: string, isNew?: boolean, checkIn?: string, checkOut?: string) => {
    setExpandedId((prev) => (prev === id ? null : id))
    
    // Fetch skip status for relevant bookings (current stay or future)
    if (checkOut && isStillRelevant(checkOut)) {
      fetchSkipStatus(id)
    }

    // Mark as viewed if it's a new reservation
    if (isNew && !viewedReservations.has(id)) {
      setViewedReservations(prev => new Set([...prev, id]))
      // Call parent callback if provided
      if (onReservationViewed) {
        onReservationViewed(id)
      }
    }
  }

  const isCurrentStay = (id: string) => currentStayIds.has(id)
  
  const isReservationViewed = (id: string) => viewedReservations.has(id)

  /** Returns true if the booking hasn't fully ended yet (checkout is today or future). */
  const isStillRelevant = (checkOut: string) => {
    const d = new Date(checkOut)
    d.setHours(0, 0, 0, 0)
    return d.getTime() >= today.getTime()
  }

  /** Fetch skip status for a booking on first expand, if upcoming. */
  const fetchSkipStatus = useCallback(async (reservationId: string) => {
    if (skipStatuses[reservationId] !== undefined) return
    try {
      const res = await fetch(`/api/dashboard/arrival-message-skip?bookingId=${encodeURIComponent(reservationId)}`)
      const data = await res.json()
      setSkipStatuses((prev) => ({ ...prev, [reservationId]: data.status ?? null }))
    } catch {
      setSkipStatuses((prev) => ({ ...prev, [reservationId]: null }))
    }
  }, [skipStatuses])

  const handleToggleSkip = async (reservation: Reservation, e: React.MouseEvent) => {
    e.stopPropagation()
    setSkipLoading((prev) => ({ ...prev, [reservation.id]: true }))
    const isSkipped = skipStatuses[reservation.id] === 'skipped_manual'
    try {
      if (isSkipped) {
        await fetch(`/api/dashboard/arrival-message-skip?bookingId=${encodeURIComponent(reservation.id)}`, {
          method: 'DELETE',
        })
        setSkipStatuses((prev) => ({ ...prev, [reservation.id]: null }))
      } else {
        await fetch('/api/dashboard/arrival-message-skip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bookingId: reservation.id,
            checkInDate: reservation.checkIn,
            guestName: reservation.guestName,
          }),
        })
        setSkipStatuses((prev) => ({ ...prev, [reservation.id]: 'skipped_manual' }))
      }
    } catch {
      // silently ignore
    } finally {
      setSkipLoading((prev) => ({ ...prev, [reservation.id]: false }))
    }
  }

  // Get platform logo/icon based on reservation source
  const getPlatformIcon = (source: string | null | undefined, size: number = 24) => {
    const sourceLower = (source || '').toLowerCase()
    
    // Container style for consistent alignment
    const containerStyle: React.CSSProperties = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: `${size}px`,
      height: `${size}px`,
      flexShrink: 0,
    }
    
    if (sourceLower.includes('airbnb')) {
      // Airbnb logo
      return (
        <span style={containerStyle}>
          <img 
            src="/airbnb-logo.png" 
            alt="Airbnb" 
            width={size} 
            height={size}
            style={{ 
              display: 'block',
              borderRadius: '50%',
              objectFit: 'cover'
            }} 
          />
        </span>
      )
    }
    if (sourceLower.includes('booking')) {
      // Booking.com logo
      return (
        <span style={containerStyle}>
          <img 
            src="/booking-logo.png" 
            alt="Booking.com" 
            width={size} 
            height={size}
            style={{ 
              display: 'block',
              borderRadius: '50%',
              objectFit: 'cover'
            }} 
          />
        </span>
      )
    }
    if (sourceLower.includes('agoda')) {
      return <span style={{ ...containerStyle, color: '#5B6670' }}><Map size={Math.round(size * 0.85)} strokeWidth={1.75} /></span>
    }
    if (sourceLower.includes('expedia')) {
      return <span style={{ ...containerStyle, color: '#5B6670' }}><Plane size={Math.round(size * 0.85)} strokeWidth={1.75} /></span>
    }
    if (sourceLower.includes('vrbo') || sourceLower.includes('homeaway')) {
      return <span style={{ ...containerStyle, color: '#5B6670' }}><Home size={Math.round(size * 0.85)} strokeWidth={1.75} /></span>
    }
    if (sourceLower.includes('tripadvisor')) {
      return <span style={{ ...containerStyle, color: '#5B6670' }}><Bird size={Math.round(size * 0.85)} strokeWidth={1.75} /></span>
    }
    if (sourceLower.includes('hotels.com')) {
      return <span style={{ ...containerStyle, color: '#5B6670' }}><Hotel size={Math.round(size * 0.85)} strokeWidth={1.75} /></span>
    }
    // הזמנה ישירה או לא מוכר
    return <span style={{ ...containerStyle, color: '#7133D9' }}><Globe size={Math.round(size * 0.85)} strokeWidth={1.75} /></span>
  }

  // Mobile List View Component
  const MobileListView = () => {
    const visibleReservations = reservations.slice(0, mobileVisibleCount)
    const hasMore = reservations.length > mobileVisibleCount
    
    return (
      <div className="d-md-none">
        {visibleReservations.map((reservation) => {
        const isExpanded = expandedId === reservation.id
        const isCurrent = isCurrentStay(reservation.id)
        
        return (
          <div
            key={reservation.id}
            className={`reservation-list-item ${isExpanded ? 'expanded' : ''} ${isCurrent ? 'current-stay' : ''}`}
            onClick={() => toggleExpanded(reservation.id, reservation.isNew, reservation.checkIn, reservation.checkOut)}
          >
            <div className="d-flex align-items-start gap-3">
              {/* Avatar */}
              <div className="reservation-avatar">
                {getPlatformIcon(reservation.source, 32)}
              </div>
              
              {/* Main Content */}
              <div className="flex-grow-1" style={{ minWidth: 0 }}>
                <div className="d-flex align-items-center gap-2 mb-1 flex-wrap">
                  <h6 className="mb-0 fw-bold" style={{ fontSize: '1rem', color: '#2F3133' }}>
                    {reservation.guestName}
                  </h6>
                  {isCurrent && <span className="current-stay-badge">בנכס</span>}
                </div>
                <div className="small mb-2" style={{ color: '#6C7884' }}>
                  {formatDate(reservation.checkIn)} - {formatDate(reservation.checkOut)}
                </div>
                <div className="d-flex align-items-center gap-3 flex-wrap">
                  <span className="small" style={{ color: '#5B6670' }}>
                    <strong style={{ color: '#2F3133' }}>{reservation.nights}</strong> לילות
                  </span>
                  <span className="small" style={{ color: '#5B6670' }}>
                    <strong style={{ color: '#2F3133' }}>
                      {reservation.adults && reservation.children ? (
                        <>
                          {reservation.adults + reservation.children}
                        </>
                      ) : reservation.guests ? (
                        reservation.guests
                      ) : (
                        '—'
                      )}
                    </strong> אורחים
                  </span>
                  <span className="fw-bold" style={{ color: '#7133D9' }}>
                    {formatCurrency(reservation.total)}
                  </span>
                </div>
              </div>
              
              {/* New Badge and Chevron Icon */}
              <div className="d-flex align-items-center gap-2">
                {reservation.isNew && !isReservationViewed(reservation.id) && (
                  <NewReservationBadge />
                )}
                
                {/* Chevron Icon */}
                <div style={{ transition: 'transform 0.2s', transform: isExpanded ? 'rotate(90deg)' : 'rotate(180deg)' }}>
                  <svg 
                    xmlns="http://www.w3.org/2000/svg" 
                    width="20" 
                    height="20" 
                    viewBox="0 0 24 24" 
                    fill="none" 
                    stroke="currentColor" 
                    strokeWidth="2" 
                    strokeLinecap="round" 
                    strokeLinejoin="round"
                    style={{ color: '#7133D9' }}
                  >
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </div>
              </div>
            </div>
            
            {/* Expanded Details */}
            {isExpanded && (
              <div className="reservation-details-card">
                <div className="reservation-detail-row">
                  <span className="reservation-detail-label">מזהה הזמנה</span>
                  <span className="reservation-detail-value fw-semibold">{reservation.id}</span>
                </div>
                
                <div className="reservation-detail-row">
                  <span className="reservation-detail-label">סטטוס</span>
                  <span className="reservation-detail-value">
                    <span
                      className={`badge ${getStatusClass(reservation.status)}`}
                      style={
                        isAwaitingApprovalStatus(reservation.status)
                          ? { border: '1px dashed rgba(0,0,0,0.35)' }
                          : undefined
                      }
                    >
                      {formatStatus(reservation.status)}
                    </span>
                  </span>
                </div>

                {onIssueReceipt &&
                  countsTowardRevenue(reservation.status) &&
                  !receiptIssuedBookingIds?.has(reservation.id) && (
                  <div className="mt-2 mb-2">
                    <button
                      type="button"
                      className="hostly-btn hostly-btn-on-light hostly-btn-primary w-100"
                      onClick={(e) => {
                        e.stopPropagation()
                        onIssueReceipt(reservation)
                      }}
                    >
                      <FileText size={16} />
                      הוצא קבלה / חשבונית
                    </button>
                  </div>
                )}
                {receiptIssuedBookingIds?.has(reservation.id) && (
                  <div
                    className="mt-2 mb-2 small text-center py-2 rounded"
                    style={{
                      background: 'rgba(16,185,129,0.1)',
                      border: '1px solid rgba(16,185,129,0.3)',
                      color: '#065F46',
                    }}
                  >
                    הופקה קבלה להזמנה זו
                  </div>
                )}

                {reservation.channelUrl && (
                  <div className="mt-2 mb-2">
                    <a
                      href={reservation.channelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="reservation-channel-message-button"
                      className="hostly-btn hostly-btn-sm w-100 d-inline-flex align-items-center justify-content-center gap-2"
                      style={{
                        background: (reservation.source || '').toLowerCase().includes('airbnb') ? '#FFF0F2' : '#EFF6FF',
                        border: `1px solid ${(reservation.source || '').toLowerCase().includes('airbnb') ? '#FF385C' : '#3B82F6'}`,
                        color: (reservation.source || '').toLowerCase().includes('airbnb') ? '#E00B41' : '#1D4ED8',
                        fontWeight: 600,
                        textDecoration: 'none',
                        borderRadius: '8px',
                        padding: '8px 12px',
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {getPlatformIcon(reservation.source, 18)}
                      <span>
                        {(reservation.source || '').toLowerCase().includes('airbnb')
                          ? 'שלח הודעה / פתח באיירבנב'
                          : `פתח הודעות ב-${reservation.source || 'ערוץ'}`}
                      </span>
                      <ExternalLink size={14} />
                    </a>
                  </div>
                )}
                
                <div className="reservation-detail-row">
                  <span className="reservation-detail-label">מספר אורחים</span>
                  <span className="reservation-detail-value">
                    {reservation.adults || reservation.children ? (
                      <>
                        {reservation.adults ? `${reservation.adults} מבוגרים` : ''}
                        {reservation.adults && reservation.children ? ' + ' : ''}
                        {reservation.children ? `${reservation.children} ילדים` : ''}
                      </>
                    ) : reservation.guests ? (
                      reservation.guests
                    ) : (
                      '—'
                    )}
                  </span>
                </div>
                
                <div className="reservation-detail-row">
                  <span className="reservation-detail-label">טלפון</span>
                  <span className="reservation-detail-value">
                    {reservation.phone ? (
                      <span className="d-inline-flex align-items-center gap-2">
                        <span dir="ltr" style={{ fontSize: '0.88rem', color: '#5B6670' }}>
                          {formatPhoneForDisplay(reservation.phone)}
                        </span>
                        <PhoneActions phone={reservation.phone} />
                      </span>
                    ) : (
                      <span className="d-inline-flex align-items-center gap-2">
                        <span style={{ fontSize: '0.82rem', color: '#9CA3AF' }}>
                          {reservation.source && !reservation.source.toLowerCase().includes('direct')
                            ? `לא סופק ע״י ${reservation.source}`
                            : 'לא הוזן'}
                        </span>
                        {onEditReservation && (
                          <button
                            type="button"
                            className="btn btn-sm py-0 px-2 d-inline-flex align-items-center gap-1"
                            data-testid="reservation-add-phone-button"
                            style={{
                              fontSize: '0.78rem',
                              borderRadius: '6px',
                              border: '1px solid #C4B5FD',
                              color: '#7133D9',
                              background: '#F5F3FF',
                            }}
                            onClick={(e) => {
                              e.stopPropagation()
                              onEditReservation(reservation)
                            }}
                          >
                            <Pencil size={11} />
                            הוסף טלפון
                          </button>
                        )}
                      </span>
                    )}
                  </span>
                </div>
                
                {reservation.email && (
                  <div className="reservation-detail-row">
                    <span className="reservation-detail-label">אימייל</span>
                    <a 
                      href={`mailto:${reservation.email}`} 
                      className="reservation-detail-value text-decoration-none" 
                      style={{ fontSize: '0.8rem', color: '#7133D9' }}
                    >
                      {reservation.email}
                    </a>
                  </div>
                )}
                
                <div className="reservation-detail-row">
                  <span className="reservation-detail-label">מקור הזמנה</span>
                  <span className="reservation-detail-value" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {getPlatformIcon(reservation.source, 20)}
                    <span>{reservation.source ?? '—'}</span>
                  </span>
                </div>
                
                <div className="reservation-detail-row">
                  <span className="reservation-detail-label">סכום כולל</span>
                  <span className="reservation-detail-value fw-bold" style={{ color: '#7133D9' }}>
                    {formatCurrency(reservation.total)}
                  </span>
                </div>
                
                <div className="reservation-detail-row">
                  <span className="reservation-detail-label">עלות ניקיון (מנקה)</span>
                  <span className="reservation-detail-value">
                    {reservation.cleaningCost && reservation.cleaningCost > 0
                      ? `${formatCurrency(reservation.cleaningCost)}${reservation.cleanerName ? ` (${reservation.cleanerName})` : ''}`
                      : 'ללא עלות ניקיון'}
                  </span>
                </div>
                
                {reservation.notes && (
                  <div className="mt-3 pt-3" style={{ borderTop: '1px solid #F2F6FA' }}>
                    <div className="reservation-detail-label mb-2">הערות</div>
                    <div className="small" style={{ 
                      background: '#ffffff', 
                      padding: '10px 12px', 
                      borderRadius: '8px',
                      lineHeight: '1.6',
                      color: '#2F3133',
                      border: '1px solid #E4EAF0'
                    }}>
                      {reservation.notes}
                    </div>
                  </div>
                )}
                
                {/* Arrival-message skip toggle (upcoming bookings only) */}
                {reservation.status !== 'cancelled' && isStillRelevant(reservation.checkOut) && (
                  <div className="mt-3 pt-3" style={{ borderTop: '1px solid #F2F6FA' }}>
                    {skipStatuses[reservation.id] === 'sent' ? (
                      <div className="d-flex align-items-center gap-2" style={{ color: '#10b981', fontSize: '13px' }}>
                        <BellRing size={14} />
                        <span>הודעת הגעה נשלחה ✅</span>
                      </div>
                    ) : (
                      <div
                        className="d-flex align-items-center justify-content-between"
                        onClick={(e) => e.stopPropagation()}
                        style={{ cursor: skipLoading[reservation.id] ? 'wait' : 'default' }}
                      >
                        <span style={{ fontSize: '13px', color: '#5B6670' }}>הודעת הגעה</span>
                        <div
                          role="switch"
                          aria-checked={skipStatuses[reservation.id] !== 'skipped_manual'}
                          onClick={(e) => handleToggleSkip(reservation, e)}
                          style={{
                            width: 44,
                            height: 24,
                            borderRadius: 12,
                            background: skipStatuses[reservation.id] === 'skipped_manual' ? '#D1D5DB' : '#7133D9',
                            position: 'relative',
                            cursor: skipLoading[reservation.id] ? 'wait' : 'pointer',
                            transition: 'background 0.2s',
                            flexShrink: 0,
                            opacity: skipLoading[reservation.id] ? 0.6 : 1,
                          }}
                        >
                          <div style={{
                            width: 18,
                            height: 18,
                            borderRadius: '50%',
                            background: '#fff',
                            position: 'absolute',
                            top: 3,
                            left: skipStatuses[reservation.id] === 'skipped_manual' ? 3 : 23,
                            transition: 'left 0.2s',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                          }} />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Action Buttons: Direct bookings allow edit + cancel; Channel bookings (Airbnb/Booking) allow editing cleaning cost and cancellation */}
                {(onEditReservation || (onDeleteReservation && reservation.status !== 'cancelled')) && (
                  <div className="mt-3 pt-3 d-flex gap-2 flex-wrap" style={{ borderTop: '1px solid #F2F6FA' }}>
                    {onEditReservation && (
                      <button
                        type="button"
                        className="hostly-btn hostly-btn-sm hostly-btn-primary flex-grow-1"
                        onClick={(e) => {
                          e.stopPropagation()
                          onEditReservation(reservation)
                        }}
                      >
                        <Pencil size={14} />
                        {reservation.source && reservation.source.toLowerCase().includes('direct') ? 'ערוך' : 'ערוך ניקיון / טלפון'}
                      </button>
                    )}
                    {onDeleteReservation && reservation.status !== 'cancelled' && (
                      <button
                        type="button"
                        className="hostly-btn hostly-btn-sm hostly-btn-danger flex-grow-1"
                        onClick={(e) => {
                          e.stopPropagation()
                          onDeleteReservation(reservation)
                        }}
                      >
                        <X size={14} />
                        בטל
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })}
      
      {/* Show More Button */}
      {hasMore && (
        <div className="d-flex justify-content-center mt-3">
          <button
            type="button"
            onClick={() => setMobileVisibleCount(prev => prev + 6)}
            className="btn btn-sm"
            style={{
              background: 'transparent',
              border: '1px solid #CED7E0',
              color: '#7133D9',
              padding: '8px 20px',
              fontSize: '0.875rem',
              fontWeight: 500,
              borderRadius: '8px',
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = '#EFEBFF'
              e.currentTarget.style.borderColor = '#7133D9'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent'
              e.currentTarget.style.borderColor = '#CED7E0'
            }}
          >
            הצג עוד
          </button>
        </div>
      )}
    </div>
    )
  }

  return (
    <>
      <style>{styles}</style>
      
      {/* Mobile View - Stacked List */}
      <MobileListView />
      
      {/* Desktop View - Table */}
      <div className="d-none d-md-block table-responsive dashboard-table-scroll-container">
      <table className="table align-middle">
        <thead>
          <tr className="text-muted small">
            <th style={{ width: '30px' }}></th>
            <th>אורח</th>
            <th>תאריכים</th>
            <th>לילות</th>
            <th>מקור</th>
            <th>סה״כ</th>
            <th>ניקיון</th>
            <th>סטטוס</th>
          </tr>
        </thead>
        <tbody>
          {reservations.map((reservation) => (
            <React.Fragment key={reservation.id}>
              <tr 
                onClick={() => toggleExpanded(reservation.id, reservation.isNew, reservation.checkIn, reservation.checkOut)}
                style={{ cursor: 'pointer' }}
                className={`${expandedId === reservation.id ? 'table-active' : ''} ${isCurrentStay(reservation.id) ? 'current-stay-reservation' : ''}`}
              >
                <td>
                  <div className="d-flex align-items-center gap-2">
                    {reservation.isNew && !isReservationViewed(reservation.id) && (
                      <NewReservationBadge />
                    )}
                    <svg 
                      xmlns="http://www.w3.org/2000/svg" 
                      width="16" 
                      height="16" 
                      viewBox="0 0 24 24" 
                      fill="none" 
                      stroke="currentColor" 
                      strokeWidth="2" 
                      strokeLinecap="round" 
                      strokeLinejoin="round"
                      style={{
                        transform: expandedId === reservation.id ? 'rotate(90deg)' : 'rotate(180deg)',
                        transition: 'transform 0.2s',
                      }}
                    >
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                  </div>
                </td>
                <td>
                  <div className="d-flex align-items-center gap-2 flex-wrap">
                    <span className="fw-semibold">{reservation.guestName}</span>
                    {isCurrentStay(reservation.id) && <span className="current-stay-badge">בנכס</span>}
                  </div>
                </td>
                <td className="small">
                  {formatDate(reservation.checkIn)} - {formatDate(reservation.checkOut)}
                </td>
                <td>{reservation.nights}</td>
                <td className="small">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {getPlatformIcon(reservation.source, 20)}
                    <span>{reservation.source ?? '—'}</span>
                  </div>
                </td>
                <td className="fw-semibold">{formatCurrency(reservation.total)}</td>
                <td className="small">
                  {reservation.cleaningCost && reservation.cleaningCost > 0 ? (
                    <span style={{ fontWeight: 600, color: 'var(--htxt-2, #374151)' }}>
                      {formatCurrency(reservation.cleaningCost)}
                    </span>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td>
                  <span
                    className={`badge ${getStatusClass(reservation.status)}`}
                    style={
                      isAwaitingApprovalStatus(reservation.status)
                        ? { border: '1px dashed rgba(0,0,0,0.35)' }
                        : undefined
                    }
                  >
                    {formatStatus(reservation.status)}
                  </span>
                </td>
              </tr>
              {expandedId === reservation.id ? (
                <tr>
                  <td colSpan={8} style={{ 
                    background: '#F8FAFB',
                    borderTop: '1px solid #E4EAF0',
                  }}>
                    <div className="p-3">
                      <div className="row g-3">
                        {/* Info — two columns */}
                        <div className="col-md-8">
                          <div className="row g-3">
                            <div className="col-md-6">
                              <div className="small mb-1" style={{ color: '#6C7884' }}>מזהה הזמנה</div>
                              <div className="fw-semibold" style={{ color: '#2F3133' }}>{reservation.id}</div>
                            </div>
                            <div className="col-md-6">
                              <div className="small mb-1" style={{ color: '#6C7884' }}>שם אורח מלא</div>
                              <div className="fw-semibold" style={{ color: '#2F3133' }}>{reservation.guestName}</div>
                            </div>
                            <div className="col-md-6">
                              <div className="small mb-1" style={{ color: '#6C7884' }}>תאריך כניסה</div>
                              <div style={{ color: '#2F3133' }}>{formatDate(reservation.checkIn)}</div>
                            </div>
                            <div className="col-md-6">
                              <div className="small mb-1" style={{ color: '#6C7884' }}>תאריך יציאה</div>
                              <div style={{ color: '#2F3133' }}>{formatDate(reservation.checkOut)}</div>
                            </div>
                            <div className="col-md-6">
                              <div className="small mb-1" style={{ color: '#6C7884' }}>מספר לילות</div>
                              <div style={{ color: '#2F3133' }}>{reservation.nights}</div>
                            </div>
                            <div className="col-md-6">
                              <div className="small mb-1" style={{ color: '#6C7884' }}>מספר אורחים</div>
                              <div style={{ color: '#2F3133' }}>
                                {reservation.adults || reservation.children ? (
                                  <>
                                    {reservation.adults ? `${reservation.adults} מבוגרים` : ''}
                                    {reservation.adults && reservation.children ? ' + ' : ''}
                                    {reservation.children ? `${reservation.children} ילדים` : ''}
                                  </>
                                ) : reservation.guests ? (
                                  reservation.guests
                                ) : (
                                  '—'
                                )}
                              </div>
                            </div>
                            <div className="col-md-6">
                              <div className="small mb-1" style={{ color: '#6C7884' }}>טלפון</div>
                              <div>
                                {reservation.phone ? (
                                  <div className="d-flex align-items-center gap-2">
                                    <span dir="ltr" style={{ fontSize: '0.88rem', color: '#5B6670' }}>
                                      {formatPhoneForDisplay(reservation.phone)}
                                    </span>
                                    <PhoneActions phone={reservation.phone} />
                                  </div>
                                ) : (
                                  <div className="d-flex align-items-center gap-2 flex-wrap">
                                    <span style={{ fontSize: '0.85rem', color: '#9CA3AF' }}>
                                      {reservation.source && !reservation.source.toLowerCase().includes('direct')
                                        ? `לא סופק ע״י ${reservation.source}`
                                        : 'לא הוזן'}
                                    </span>
                                    {onEditReservation && (
                                      <button
                                        type="button"
                                        className="btn btn-sm py-0 px-2 d-inline-flex align-items-center gap-1"
                                        style={{
                                          fontSize: '0.78rem',
                                          borderRadius: '6px',
                                          border: '1px solid #C4B5FD',
                                          color: '#7133D9',
                                          background: '#F5F3FF',
                                        }}
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          onEditReservation(reservation)
                                        }}
                                      >
                                        <Pencil size={11} />
                                        הוסף טלפון
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                            {reservation.email ? (
                              <div className="col-md-6">
                                <div className="small mb-1" style={{ color: '#6C7884' }}>אימייל</div>
                                <div>
                                  <a href={`mailto:${reservation.email}`} className="text-decoration-none" style={{ color: '#7133D9' }}>
                                    {reservation.email}
                                  </a>
                                </div>
                              </div>
                            ) : null}
                            <div className="col-md-6">
                              <div className="small mb-1" style={{ color: '#6C7884' }}>מקור הזמנה</div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#2F3133' }}>
                                {getPlatformIcon(reservation.source, 20)}
                                <span>{reservation.source ?? '—'}</span>
                              </div>
                            </div>
                            <div className="col-md-6">
                              <div className="small mb-1" style={{ color: '#6C7884' }}>סכום כולל</div>
                              <div className="fw-bold" style={{ color: '#7133D9' }}>{formatCurrency(reservation.total)}</div>
                            </div>
                            <div className="col-md-6">
                              <div className="small mb-1" style={{ color: '#6C7884' }}>עלות ניקיון (מנקה)</div>
                              <div style={{ color: '#2F3133', fontWeight: 600 }}>
                                {reservation.cleaningCost && reservation.cleaningCost > 0 ? (
                                  <>
                                    {formatCurrency(reservation.cleaningCost)}
                                    {reservation.cleanerName ? ` (${reservation.cleanerName})` : ''}
                                  </>
                                ) : (
                                  'ללא עלות ניקיון'
                                )}
                              </div>
                            </div>
                            {reservation.notes ? (
                              <div className="col-12">
                                <div className="small mb-1" style={{ color: '#6C7884' }}>הערות</div>
                                <div className="border rounded p-2" style={{
                                  background: '#ffffff',
                                  borderColor: '#E4EAF0',
                                  color: '#2F3133',
                                }}>{reservation.notes}</div>
                              </div>
                            ) : null}
                          </div>
                        </div>

                        {/* Actions — third column */}
                        <div className="col-md-4">
                          <div
                            className="d-flex flex-column gap-2 h-100"
                            style={{
                              padding: '0.85rem',
                              borderRadius: 12,
                              background: '#ffffff',
                              border: '1px solid #E4EAF0',
                            }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div
                              className="small fw-semibold mb-1"
                              style={{ color: '#5B6670' }}
                            >
                              פעולות
                            </div>
                            {onIssueReceipt &&
                              countsTowardRevenue(reservation.status) &&
                              !receiptIssuedBookingIds?.has(reservation.id) && (
                              <button
                                type="button"
                                className="hostly-btn hostly-btn-on-light hostly-btn-primary w-100"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onIssueReceipt(reservation)
                                }}
                              >
                                <FileText size={16} />
                                הוצא קבלה / חשבונית
                              </button>
                            )}
                            {receiptIssuedBookingIds?.has(reservation.id) && (
                              <div
                                className="small text-center py-2 rounded"
                                style={{
                                  background: 'rgba(16,185,129,0.1)',
                                  border: '1px solid rgba(16,185,129,0.3)',
                                  color: '#065F46',
                                }}
                              >
                                הופקה קבלה להזמנה זו
                              </div>
                            )}
                            {reservation.channelUrl && (
                              <a
                                href={reservation.channelUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-testid="reservation-channel-message-desktop"
                                className="hostly-btn hostly-btn-sm w-100 d-inline-flex align-items-center justify-content-center gap-2"
                                style={{
                                  background: (reservation.source || '').toLowerCase().includes('airbnb') ? '#FFF0F2' : '#EFF6FF',
                                  border: `1px solid ${(reservation.source || '').toLowerCase().includes('airbnb') ? '#FF385C' : '#3B82F6'}`,
                                  color: (reservation.source || '').toLowerCase().includes('airbnb') ? '#E00B41' : '#1D4ED8',
                                  fontWeight: 600,
                                  textDecoration: 'none',
                                  borderRadius: '6px',
                                  padding: '7px 10px',
                                }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                {getPlatformIcon(reservation.source, 16)}
                                <span>
                                  {(reservation.source || '').toLowerCase().includes('airbnb')
                                    ? 'שלח הודעה באיירבנב'
                                    : `פתח ב-${reservation.source || 'ערוץ'}`}
                                </span>
                                <ExternalLink size={14} />
                              </a>
                            )}
                            {onEditReservation && (
                              <button
                                type="button"
                                className="hostly-btn hostly-btn-sm hostly-btn-ghost w-100"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onEditReservation(reservation)
                                }}
                              >
                                <Pencil size={14} />
                                {reservation.source && reservation.source.toLowerCase().includes('direct')
                                  ? 'ערוך הזמנה'
                                  : 'ערוך פרטים וניקיון'}
                              </button>
                            )}
                            {onDeleteReservation && reservation.status !== 'cancelled' && (
                              <button
                                type="button"
                                className="hostly-btn hostly-btn-sm hostly-btn-danger w-100"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onDeleteReservation(reservation)
                                }}
                              >
                                <X size={14} />
                                בטל הזמנה
                              </button>
                            )}
                            {reservation.source &&
                              (onEditReservation || onDeleteReservation) && (
                              <p className="small mb-0 mt-1" style={{ color: '#9CA3AF' }}>
                                {reservation.source.toLowerCase().includes('direct')
                                  ? 'עריכה וביטול להזמנות ישירות'
                                  : `הזמנת ${reservation.source} — עריכת טלפון וניקיון, או ביטול לסנכרון`}
                              </p>
                            )}
                            {/* Arrival-message skip toggle */}
                            {reservation.status !== 'cancelled' && isStillRelevant(reservation.checkOut) && (
                              <div style={{ borderTop: '1px solid #F2F6FA', paddingTop: '10px', marginTop: '4px' }}>
                                {skipStatuses[reservation.id] === 'sent' ? (
                                  <div className="d-flex align-items-center gap-2" style={{ color: '#10b981', fontSize: '13px' }}>
                                    <BellRing size={13} />
                                    <span>הודעת הגעה נשלחה ✅</span>
                                  </div>
                                ) : (
                                  <div
                                    className="d-flex align-items-center justify-content-between"
                                    onClick={(e) => e.stopPropagation()}
                                    style={{ cursor: skipLoading[reservation.id] ? 'wait' : 'default' }}
                                  >
                                    <span style={{ fontSize: '13px', color: '#5B6670' }}>הודעת הגעה</span>
                                    <div
                                      role="switch"
                                      aria-checked={skipStatuses[reservation.id] !== 'skipped_manual'}
                                      onClick={(e) => handleToggleSkip(reservation, e)}
                                      style={{
                                        width: 44,
                                        height: 24,
                                        borderRadius: 12,
                                        background: skipStatuses[reservation.id] === 'skipped_manual' ? '#D1D5DB' : '#7133D9',
                                        position: 'relative',
                                        cursor: skipLoading[reservation.id] ? 'wait' : 'pointer',
                                        transition: 'background 0.2s',
                                        flexShrink: 0,
                                        opacity: skipLoading[reservation.id] ? 0.6 : 1,
                                      }}
                                    >
                                      <div style={{
                                        width: 18,
                                        height: 18,
                                        borderRadius: '50%',
                                        background: '#fff',
                                        position: 'absolute',
                                        top: 3,
                                        left: skipStatuses[reservation.id] === 'skipped_manual' ? 3 : 23,
                                        transition: 'left 0.2s',
                                        boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                                      }} />
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : null}
            </React.Fragment>
          ))}
        </tbody>
      </table>
      </div>
    </>
  )
}

export default ReservationsTable
