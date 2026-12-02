import type { ContextErrorCode } from '../context'
import type { ProposedAction } from '../actions/types'
import { PENDING_ACTION_TTL_MS } from '../actions/types'
import { formatNightCount, formatNightSpan, formatPrice } from '../ui/format'
import type { SenderIdentity } from './senderIdentity'

type IdentityFailure = Extract<SenderIdentity, { ok: false }>['code']

export const IDENTITY_REPLIES: Record<IdentityFailure, string> = {
  unknown: 'המספר הזה לא מחובר לחשבון ב־Hostly. כדי להשתמש בעוזר, ודאו שזה מספר הטלפון שמופיע בפרופיל שלכם.',
  ambiguous: 'המספר הזה מופיע ביותר מחשבון אחד ב־Hostly, ולכן לא ניתן לחבר אותו אוטומטית. פנו לתמיכה.',
  inactive: 'העוזר החכם כבוי עבור המספר הזה. פנו לתמיכה כדי להפעיל אותו.',
}

export const CONTEXT_REPLIES: Record<ContextErrorCode, string> = {
  user_not_found: IDENTITY_REPLIES.unknown,
  demo_account: 'העוזר החכם אינו זמין בחשבון הדמו.',
  beds24_suspended: 'החיבור למערכת ניהול הנכסים מושהה. יש לחדש את הקרדיט בחשבון.',
  no_property: 'לא הוגדר נכס לחשבון שלך.',
  no_rooms: 'לא הוגדרו חדרים לנכס שלך.',
}

export const UNSUPPORTED_REPLY = 'כרגע אני מבין רק הודעות טקסט. כתבו לי במילים מה תרצו לבדוק או לשנות.'
export const RATE_LIMIT_REPLY = 'הגעת למגבלת השימוש לשעה. נסו שוב מאוחר יותר.'
export const EMPTY_ANSWER_REPLY = 'לא הצלחתי לנסח תשובה. נסו לנסח את הבקשה אחרת.'
export const GENERIC_ERROR_REPLY = 'אירעה שגיאה. נסו שוב בעוד רגע.'

const TTL_MINUTES = Math.round(PENDING_ACTION_TTL_MS / 60_000)

/** The confirmation text is built from the stored action, never from the model's wording. */
export function proposalSummary(action: ProposedAction): string {
  const { payload } = action
  const nights = `${formatNightSpan(payload.from, payload.to)} (${formatNightCount(payload.nights)})`
  const lines =
    action.actionType === 'block_dates'
      ? ['*חסימת תאריכים*', `חדר: ${payload.roomName}`, `לילות: ${nights}`, `סיבה: ${action.payload.reason}`]
      : [
          '*עדכון מחיר בסיס*',
          `חדר: ${payload.roomName}`,
          `לילות: ${nights}`,
          `מחיר חדש: ${formatPrice(action.payload.newPrice)}`,
          ...action.payload.channelPrices.map((channel) => `${channel.name}: ${formatPrice(channel.price)}`),
        ]
  return [...lines, '', `לביצוע לחצו ״אשר״. האישור בתוקף ${TTL_MINUTES} דקות.`].join('\n')
}
