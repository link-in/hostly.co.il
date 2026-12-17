# מפת בדיקות — לפי סדר הרצה

קטלוג של כל הבדיקות האוטומטיות בפרויקט: מה כל קובץ בודק, כמה בדיקות יש בו, ובאילו פקודות הוא רץ. להסבר על השכבות ועל מתי להוסיף איזה סוג בדיקה, ראו **[TESTING.md](TESTING.md)**.

## איך מריצים

| פקודה | מה היא מריצה |
|---|---|
| `npm test` | כל בדיקות Vitest (יחידה + אינטגרציה) |
| `npm run test:coverage` | כמו למעלה, עם דוח כיסוי |
| `npm run test:e2e` | בדיקות Playwright (E2E מדומה) |
| `npm run test:all` | `npm test` ואז `npm run test:e2e`, ברצף |
| `npx tsc --noEmit` | טייפצ'ק (לא בדיקה פונקציונלית, אבל רץ יחד עם הבדיקות ב-CI) |

**הערה על "סדר הרצה":** Vitest מריץ קובצי בדיקה שונים **במקביל** (בין קבצים אין סדר כרונולוגי מובטח), ובתוך קובץ בודד הבדיקות רצות בסדר שהן מוגדרות בו. הטבלאות למטה מסודרות לפי סדר **לוגי** — שכבה 1 (יחידה) ← שכבה 2 (אינטגרציה) ← שכבה 3 (E2E) — לפי הכניסה שלהן ל-CI (`.github/workflows/ci.yml`): קודם ה-job `test` (Vitest + build), ואז ה-job `e2e` (Playwright, רץ במקביל אבל תלוי-build בפני עצמו).

**סה"כ נכון להיום:** 411 בדיקות Vitest + 10 תרחישי Playwright בקטלוג (עודכנו עם בדיקות HOS-11 לרשימת הלקוחות + אתחול עציל של Supabase).

---

## שכבה 1 — יחידה (Unit, Vitest)

בדיקות על פונקציות טהורות, ללא רשת ו-DB.

| # | קובץ | # בדיקות | מה נבדק | הערות |
|---|---|---|---|---|
| 1 | `src/lib/bookings/normalizer.test.ts` | 34 | נירמול הזמנות מ-Beds24: `extractInvoiceTotal`, `parseBookingSource`, `extractBookingId`, `isConfirmedBookingStatus`, `normalizeBookingItem`, `extractUserTokens` | קיים מלפני פיצ'ר החסימה — משמש כדוגמה למבנה בדיקות בפרויקט |
| 2 | `src/lib/availability/blocking.test.ts` **(חדש)** | 32 | לוגיקת חסימת/שחרור תאריכים: `expandDateRangeLocal`, `buildCacheRowsFromPayload`, `overlayAvailabilityCache`, `writeCacheAvailability` (כולל דיווח על שגיאות Supabase במקום לבלוע אותן) | כולל 3 בדיקות **רגרסיה** מפורשות לבאגים שתוקנו: (א) off-by-one בפענוח תאריך מקומי, (ב) שימור מחיר קיים כששוחררת חסימה, (ג) הזרקת entry סינתטי לתאריך חסום שאין לו מחיר ב-Beds24. משתמש ב-`vi.mock('@/lib/supabase/server')` + `createFakeSupabaseClient` |
| 3 | `src/lib/dashboard/calendarDates.test.ts` **(חדש)** | 19 | עזרי תאריכים ללוח השנה: `normalizeDate`, `toKey`, `isSameDay`, `addDays`, `sortDates`, `buildDateRanges` | חולצו מ-`CalendarPricing.tsx` כדי שיהיו ניתנים לבדיקה ישירה; כוללות בדיקות גבול (חציית חודש/שנה) |
| 4 | `src/lib/webhook/processor.test.ts` | 13 | סינון סטטוס הזמנה, בניית שם אורח, זיהוי מקור הזמנה (Airbnb/Booking), בניית הודעת בעל דירה | קיים מלפני פיצ'ר החסימה |
| 5 | `src/__tests__/availability-cache.test.ts` | 23 | יצירת API key, ולידציית תאריכים/טווחים ל-Calendar API הציבורי, צורת תגובת `CachedAvailability`, ולידציית חדרים מורשים, תנאי הפעלת רענון cache מ-webhook, **(חדש)** לוגיקת טריות ה-cache ב-`/api/public/calendar` (cache-first), **(חדש)** לוגיקת פתרון טוקן Beds24 (משתמש מול env) | קיים מלפני פיצ'ר החסימה; הורחב עם תיקון פערי ה-cache |
| 6 | `src/lib/utils/phoneFormatter.test.ts` | 26 | נירמול וולידציה של מספרי טלפון ישראליים (נייד/קווי, פורמטים שונים); **(חדש)** `formatPhoneForDisplay` — עיצוב תצוגה מקומי (`050-595-2822`) ממחרוזת גולמית מ-Beds24 בכל פורמט, כולל שמירת מספרים בין-לאומיים לא-ישראליים כמו שהם | קיים מלפני פיצ'ר החסימה; הורחב בגלל תצוגת טלפון שגויה בטבלת הזמנות/לקוחות |
| 7 | `src/lib/reviewReminders/message.test.ts` **(חדש)** | 6 | בניית הודעת WhatsApp לביקורת אחרי צ'ק-אאוט: קישור לביקורת בגוגל להזמנה ישירה/לא ידועה, השמטת השורה כשאין קישור מוגדר, תזכורת Airbnb/Booking.com בלי קישור | פונקציה טהורה (`buildReviewReminderMessage`), חלק מפיצ'ר תזכורת הביקורת אחרי צ'ק-אאוט |
| 8 | `src/lib/reviewReminders/dateUtils.test.ts` **(חדש)** | 6 | חישוב "אתמול" באזור הזמן של ישראל (`getDateStringInTimeZone`, `getYesterdayInIsrael`): חציית חודש/שנה, וגם רגע לילה שבו UTC ו-Israel חלוקים על היום הקלנדרי | פונקציה טהורה מבוססת `Intl.DateTimeFormat` עם `timeZone` מפורש — לא תלויה ב-TZ של מכונת ההרצה |
| 9 | `src/lib/db/users.test.ts` **(חדש)** | 8 | `getUsersWithBeds24Access`: מחזיר משתמש עם access token בלבד (בלי refresh token — המקרה האמיתי הנפוץ, טוקן ארוך-חיים), מחזיר משתמש עם שני הטוקנים, מסנן משתמש בלי access token בכלל, מסנן משתמש בלי `property_id`; **(חדש)** `getOwnerInfoByPropertyRoom`: מחזיר גם את המספר הראשי וגם את המספר המשני ב-`phoneNumbers` כששניהם מוגדרים, נופל למספר הראשי בלבד כשאין משני, מחזיר מערך ריק כשאין שום מספר, ונופל ל-`OWNER_PHONE_NUMBER` מה-env כשהמשתמש לא נמצא ב-DB | בדיקת **רגרסיה** לבאג שגילינו בפרודקשן: השאילתה חסמה `.not('beds24_refresh_token','is',null)` וכך הוציאה מהרשימה כל מארח עם טוקן ארוך-חיים בלי refresh token — כולל המשתמש האמיתי הראשון של המערכת, מה שגרם לקרון היומי (`review-reminders`) לא לעבד אף משתמש (`usersProcessed: 0`). בדיקות `getOwnerInfoByPropertyRoom` הן חלק מפיצ'ר "מספר טלפון נוסף להתראות" |
| 10 | `src/lib/notifications/ownerPhones.test.ts` **(חדש)** | 8 | `buildOwnerPhoneList`: נירמול/דדופליקציה/השמטת ערכים ריקים בין מספר ראשי ומשני; `sendWhatsAppToAll`: שולח את אותה הודעה לכל מספר ברשימה ומחזיר תוצאה פר-נמען, כשל של נמען אחד לא עוצר את השליחה לאחרים, רשימה ריקה לא שולחת כלום | פונקציות עזר משותפות לפיצ'ר "מספר טלפון נוסף להתראות" — משמשות בכל 4 המקומות ששולחים הודעת WhatsApp לבעל הבית: `webhook/processor.ts`, `public/booking/route.ts`, `public/booking/confirm/route.ts`, `check-in/submit/route.ts` |
| 10b | `src/lib/linear/previewComment.test.ts` **(חדש)** | 10 | חילוץ מזהה משימת Linear מתיאור PR (`Fixes HOS-7`), בניית תגובת Preview בעברית, ומניעת כפילות של אותו קישור | משמש את `.github/workflows/linear-preview-comment.yml` |
| 10c | `src/components/dashboardNav.test.ts` **(חדש)** | 9 | `isNavItemVisible` / `getVisibleNavItems` / `getVisibleNavSections`: צ'ק-אין דיגיטלי נשאר ברשימה אבל מסומן `hidden`, לא מופיע באף מקטע תפריט, ושאר הקישורים נשארים; החזרת הפריט כשמסירים את הדגל | HOS-12 — הסתרה זמנית מהתפריט בלי למחוק את הדף |
| 10d | `src/lib/supabase/env.test.ts` **(חדש)** | 6 | `getSupabaseAnonEnv` זורק בלי URL/מפתח ומחזיר ערכים כשהם מוגדרים; ייבוא `server.ts` **לא** זורק בזמן טעינת מודול בלי env (רגרסיה ל-Vercel `collect page data`); `createServerClient` / `createServiceRoleClient` זורקים רק בקריאה | מונע כשל `next build` כש-Supabase env חסר בשלב איסוף נתוני עמוד |
| 10e | `src/lib/availability/sync.test.ts` **(חדש)** | 18 | אימות שחסימה באמת נסגרה ב-Beds24: פענוח `/inventory/rooms/availability` ו-`/inventory/rooms/calendar` (כולל `Blackout` באותיות שונות ו-`numAvail <= 0`), `findStillOpenDates` (פתוח רק עם ראיה חיובית), `blockedDatesByRoom`, `bookableInBeds24` / `markUnsyncedBlocks`, `verifyDatesBlocked` (בדיקה חוזרת אחת, `null` כש-Beds24 לא זמין), `findUnappliedBlocks`, `pushBlackout` | HOS-31 — מונע הצגת "התאריכים נסגרו" כשהערוצים עדיין מוכרים את התאריך |
| 10f | `src/lib/dashboard/unsyncedBlocks.test.ts` **(חדש)** | 3 | `formatShortDate`, `getUnsyncedBlockedDates` (ממוין, ייחודי, בלי תאריכי עבר), `dateFromKey` בלי הזזת UTC | עזרי צד-לקוח לבאנר "תאריכים שחסמת עדיין פתוחים" |
| 10g | `src/lib/bookings/bookingOwnership.test.ts` **(חדש)** | 11 | בעלות על הזמנה: `findBookingLocation` (תשובת `{ data }` או מערך, התעלמות מהזמנות אחרות, נכס או חדר חסרים) ו-`isBookingOwnedBy` (חדר של המשתמש, חדר זר, נכס אחר עם אותו מזהה חדר, משתמש בלי נכס) | פונקציות טהורות. השליפה מ-Beds24 נבדקת ב-`bookings/route.test.ts` |
| 10h | `src/lib/bookings/bookingSchemas.test.ts` **(חדש)** | 25 | סכמות זוד ליצירה, עדכון וביטול הזמנה: הגוף שלוח הבקרה שולח בכל אחד מהם עובר; שדה לא מוכר, תאריך לא תקין, יציאה לפני הגעה, מספר אורחים לא תקין, סטטוס לא מוכר ומזהה לא מספרי נדחים | הדוגמאות התקינות מועתקות מהגופים ש-`DashboardClient.tsx` שולח |
| 10i | `src/lib/dashboard/minStay.test.ts` | 17 | כלל מינימום הלילות: פענוח השדה בטופס, ברירת המחדל (2 בחמישי ושישי, 1 בשאר), כלל של נכס, `minStayRuleSchema` (1 עד 365, שלם, בלי שדות נוספים), `parseMinStayRuleResponse` עם נפילה לברירת המחדל | |
| 10j | `src/lib/dashboard/priceCalendar.test.ts` | 7 | רשומות היומן של טופס המחיר הבודד: פיצול לפי מינימום לילות, ערך מפורש גובר, כלל של נכס | |
| 10k | `src/lib/pricing/minStayRuleStore.test.ts` **(חדש)** | 7 | קריאת הכלל מ-`property_settings`: הכלל של הנכס, ברירת מחדל לנכס בלי הגדרה, בלי זליגה בין משתמשים, ברירת מחדל כשהטבלה עוד לא קיימת או כש-Supabase נופל | מוק ל-`createServiceRoleClient` |
| 10l | `src/lib/dates/isoDate.test.ts` **(חדש)** | 13 | תאריכי יומן מקומיים: המרה הלוך וחזור בלי הזזת יום, דחיית תאריך לא קיים, טווח כולל (מעבר שנה, שנה מעוברת), לילות שהייה בלי יום העזיבה, טווח מהיום ל-N חודשים | |
| 10m | `src/lib/beds24/calendar.test.ts` **(חדש)** | 17 | המפענח היחיד ליומן של Beds24: טווחים, שורה לכל יום, יום בודד, תשובה בלי עטיפת חדר ומערך חשוף; מחיר מקונן; ימים בלי מחיר או זמינות נשמרים עם שדות חסרים; בלי הזזת תאריך; קלט לא תקין; `isClosedDay`, `effectiveNumAvail`, `hasAvailabilityInfo`, `priceForGuests` | |
| 10n | `src/lib/beds24/bookedNights.test.ts` **(חדש)** | 6 | הלילות התפוסים מהזמנות: עד יום העזיבה ולא כולל, דילוג על מבוטלות (טקסט או 0), קלט חלקי; הבקשה ל-Beds24 מכסה כל הזמנה שחופפת לחלון; כשל מחזיר קבוצה ריקה | מוק ל-`fetchWithTokenRefresh` |
| 10o | `src/lib/beds24/client.test.ts` **(חדש)** | 14 | הלקוח המשותף: בניית כתובת (ערכים ריקים, ערכים חוזרים); קריאה מחזירה גוף, מעבירה טוקנים ולא נרשמת ביומן; קריאה עוברת גם כשהקרדיטים כמעט נגמרו; אי-התאמה לסכמה, שגיאת רשת וגוף שלא ניתן לקרוא הם כשל ולא חריגה; כתיבה נרשמת עם תוכן וקרדיטים; `success:false` בתוך 2xx; חסימת כתיבה מראש ורישום החסימה; קרדיטים לכל חשבון בנפרד; חזרה אחרי איפוס החלון; סימון השעיה ב-402; יומן מותאם | מוק ל-`fetchWithTokenRefresh`, `markBeds24Suspended`, `logBeds24Write` |
| 10p | `src/lib/beds24/writeLog.test.ts` **(חדש)** | 2 | שורה אחת עם הקרדיטים והתוכן; לא זורק כש-Supabase מחזירה שגיאה או זורקת | מוק ל-Supabase |

## שכבה 2 — אינטגרציה (Integration, Vitest + מוקים)

בדיקות על handlers שלמים (`GET`/`POST`), עם Beds24 ו-Supabase **מדומים** — אין קריאת רשת אמיתית.

| # | קובץ | # בדיקות | מה נבדק | הערות |
|---|---|---|---|---|
| 11 | `src/app/api/dashboard/rooms/route.test.ts` **(חדש)** | 4 | `POST` שולח `numAvail:0` ל-Beds24 וכותב ל-`availability_cache`; `GET` מציג תאריך חסום גם כש-Beds24 לא מחזיר אותו (2 תרחישים); **round-trip מלא**: חסימה → GET מציג חסום → שחרור → GET מציג פתוח | מחליף את הבדיקה המנואלית שבוצעה בעבר עם scripts (`check-availability.mjs`, `test-block-roundtrip.mjs`) מול Beds24 חי. משתמש ב-`src/__tests__/fixtures/beds24.ts` ו-`src/__tests__/helpers/fakeSupabase.ts` (שניהם חדשים) |
| 12 | `src/app/api/public/calendar/route.test.ts` **(חדש)** | 6 | `GET` בפועל: מגיש מה-cache כשהוא טרי בלי לגעת ב-Beds24; fetch חי כשאין cache; fetch חי כש-cache ישן (חוצה את `CACHE_FRESHNESS_MS`); 503 כשאין טוקנים בכלל; 401 מפתח לא תקין; 403 חדר לא מורשה | בודק את לוגיקת ה-cache-first שנוספה ב-`/api/public/calendar`; דרש הרחבת `fakeSupabase.ts` עם `.single()`/`.order()`/`.limit()`/`.gte()`/`.lte()` |
| 13 | `src/lib/webhook/processor.integration.test.ts` **(חדש)** | 5 | `processWebhook` בפועל: מעדיף טוקן Beds24 של המשתמש; נופל לטוקן env כשלמשתמש אין; לא מרענן cache כשאין טוקן בכלל; לא מרענן כשלא נמצא משתמש להזמנה; לא מרענן להזמנה מבוטלת | בודק את פתרון הטוקן שנוסף ל-`maybeRefreshCache()` (multi-tenant); ה-mock של `getOwnerInfoByPropertyRoom` כולל גם `phoneNumbers: []` (פיצ'ר מספר טלפון נוסף) |
| 14 | `src/lib/reviewReminders/service.test.ts` **(חדש)** | 8 | `processReviewRemindersForUser` בפועל: הודעת גוגל להזמנה ישירה/לא ידועה, הודעת Airbnb ללא קישור, דילוג על סטטוס לא מאושר, דילוג + לוג כשאין טלפון, דדופליקציה לפי `booking_id`, לוג כשלון שליחה, אין קריסה כש-Beds24 מחזיר שגיאה, עיבוד עצמאי של כמה הזמנות בריצה אחת | מוקים ל-`fetchWithTokenRefresh`, `sendWhatsAppMessage`, ול-`review_reminders_log` (`@/lib/db/reviewReminders`) |
| 15 | `src/app/api/cron/review-reminders/route.test.ts` **(חדש)** | 6 | שומר-הרשאה (401 בלי `CRON_SECRET`/עם סוד שגוי/כשלא מוגדר בסביבה כלל, 200 עם הסוד הנכון); סכימת סיכומים מכמה משתמשים; בידוד כשלון של משתמש אחד כך שהמשתמשים האחרים עדיין מעובדים | מוקים ל-`getUsersWithBeds24Access`, `processReviewRemindersForUser` ו-`getYesterdayInIsrael` |
| 16 | `src/app/api/dashboard/review-reminders/test-send/route.test.ts` **(חדש)** | 5 | כפתור "שלח הודעת בדיקה" בפרופיל: 401 ללא סשן, 400 בלי מספר טלפון, שליחת תצוגה מקדימה למספר של המשתמש עצמו (לא לאורח אמיתי), בחירת ערוץ מפורש/נפילה ל-`direct` בערוץ לא תקין, 502 כשה-WhatsApp נכשל | מוקים ל-`next-auth` ול-`sendWhatsAppMessage`; אינו נוגע ב-Beds24/DB בכלל |
| 17 | `src/app/api/dashboard/review-reminders/send-now/route.test.ts` **(חדש)** | 7 | כפתור "הפעל שליחה עבור אתמול" בפרופיל: 401 ללא סשן, 403 למשתמש דמו, 400 בלי חיבור Beds24, **ריצה מוצלחת עם access token בלבד בלי refresh token** (בדיקת רגרסיה לאותו באג), ריצה מול `processReviewRemindersForUser` עם משתמש הסשן ותאריך "אתמול" כברירת מחדל, תאריך מפורש תקין, נפילה ל"אתמול" בתאריך לא תקין | מוקים ל-`next-auth`, ל-`processReviewRemindersForUser` ול-`getYesterdayInIsrael`; מפעיל את אותה לוגיקה אמיתית שהקרון היומי מפעיל, עבור המשתמש המחובר בלבד |
| 17b | `src/lib/availability/reconcile.test.ts` **(חדש)** | 8 | `groupManualBlocks`, `listManualBlocks` (רק `is_manual_block` בחלון התאריכים), הודעת WhatsApp לבעל הנכס, `reconcileRoomBlocks`: אין פעולה כשהכול סגור, סגירה מחדש + אימות + התראה כשיש סטייה, דיווח כשל כש-Beds24 דוחה, אין נגיעה כש-Beds24 לא זמין | מוקים ל-`@/lib/availability/sync` ול-`sendWhatsAppToAll`; Supabase דרך `createFakeSupabaseClient` |
| 17c | `src/app/api/cron/block-sync/route.test.ts` **(חדש)** | 4 | שומר-הרשאה (`CRON_SECRET`), חלון תאריכים מהיום לשנה קדימה, סכימת תוצאות, בידוד חדר שנכשל | מוקים ל-`listManualBlocks` / `reconcileRoomBlocks` |
| 17d | `src/app/api/dashboard/bookings/route.test.ts` | 36 | התחברות ובעלות על חדר בכל ארבע הפעולות; **בעלות על הזמנה לפי מזהה** בעדכון ובביטול (403 להזמנה בחדר של משתמש אחר, 404 כשההזמנה לא נמצאה, 502 כשהשליפה נכשלת, ובכל המקרים בלי כתיבה ל-Beds24); הנכס נלקח מהחשבון והחדר מההזמנה עצמה; העברת הזמנה לחדר אחר של אותו משתמש; 400 על קלט לא תקין ביצירה, בעדכון ובביטול | מוק ל-`fetchWithTokenRefresh`: הקריאה הראשונה היא שליפת ההזמנה (`lookupResponse`) והשנייה היא הכתיבה |
| 17e | `src/app/api/dashboard/min-stay-rule/route.test.ts` **(חדש)** | 3 | 401 בלי התחברות; הכלל של הנכס של המשתמש; משתמש דמו מקבל ברירת מחדל בלי קריאה למסד הנתונים | |
| 17f | `src/lib/availability/cache.minStay.test.ts` **(חדש)** | 2 | `refreshRoomCache` מבקש מ-Beds24 את מינימום הלילות (`includeMinStay`) ושומר אותו במטמון, כך שחמישי ושישי נשארים עם 2 לילות | מוקים ל-`fetchWithTokenRefresh` ול-Supabase |

## שכבה 3 — E2E מדומה (Playwright)

בדיקת דפדפן אמיתי (headless), אבל **ללא רשת חיה** — כל קריאות ה-API מיורטות עם `page.route()`.

| # | קובץ | # תרחישים | מה נבדק | הערות |
|---|---|---|---|---|
| 18 | `e2e/calendar-blocking.spec.ts` **(חדש)** | 1 | זרימת משתמש מלאה: כניסה כמשתמש דמו → ניווט קדימה בלוח השנה → בחירת תאריך פנוי → "סגור להזמנות" → אימות Toast + badge "חסום" → בחירה מחדש → "שחרר חסימה" → אימות שהתאריך נפתח מחדש | התחברות בהזרקת session cookie חתום (`e2e/helpers/session.ts`) ולא טופס login אמיתי — כדי לא להיות תלויים ב-Supabase. `**/api/dashboard/rooms` (POST) ו-`**/api/dashboard/cache/refresh` מיורטים; `**/api/auth/**` **לא** מיורט (עובד אמיתי, בלי I/O ל-DB בפועל). ריצה: `next build && next start` פנימי דרך `playwright.config.ts` — ריצה ראשונה איטית יותר (build) |
| 19 | `e2e/login-password-toggle.spec.ts` **(חדש)** | 1 | מסך התחברות: שדה הסיסמה מתחיל מוסתר (`type=password`) → לחיצה על "הצג סיסמה" מחליפה לטקסט גלוי בלי לאבד את הערך → "הסתר סיסמה" מחזירה לנקודות | אין התחברות אמיתית ואין תלות ב-Supabase — רק טופס ה-landing ב-`/` |
| 20 | `e2e/mobile-calendar-loader.spec.ts` **(חדש)** | 2 | במובייל בזמן טעינה: לודר ההזמנות מוצג, לודר לוח השנה/הסיכום מוסתר ולוח השנה עצמו נראה; בדסקטופ לודר לוח השנה נשאר | עוצר את `/api/commission-rates` כדי להשאיר את מצב הטעינה על המסך; משתמש ב-cookie דמו כמו שאר בדיקות הדשבורד |
| 21 | `e2e/reservation-call-icon.spec.ts` **(חדש)** | 1 | בהצגת הזמנה מורחבת במובייל, כפתור השיחה העגול הוא סגול מותג (`#7133D9`) ולא ורוד ישן (`#f093fb`), ווואטסאפ נשאר ירוק | HOS-8; משתמש בהזמנת דמו `מור אלמוג` עם מספר טלפון |
| 22 | `e2e/hide-digital-checkin-nav.spec.ts` **(חדש)** | 2 | בדסקטופ קישור צ'ק-אין דיגיטלי לא מופיע בסיידבר; במובייל הוא לא מופיע במגירת "עוד"; קישור "כל ההזמנות" נשאר | HOS-12; cookie דמו כמו שאר בדיקות הדשבורד |
| 23 | `e2e/customers-light-theme.spec.ts` **(חדש)** | 3 | רשימת לקוחות: כותרת ושם אורח בטקסט כהה (`#2F3133`), מונה בסגול מותג על רקע בהיר, קישורי טלפון/אימייל בסגול מותג (`#7133D9`) ולא לבן/ורוד ישן; סינון לפי שם; אותו פלט בדסקטופ ובמובייל | HOS-11; מיירט `/api/dashboard/customers` עם שני לקוחות דמו |
| 24 | `e2e/unsynced-blocks-banner.spec.ts` **(חדש)** | 1 | בעל נכס (לא דמו): ה-API מסמן תאריך `unsynced` → מוצג באנר "תאריכים שחסמת עדיין פתוחים להזמנה בערוצים" עם התאריך → "סגור שוב" שולח `blackout` רק לתאריך הזה → הבאנר נעלם | מיירט `**/api/dashboard/**` (כולל `room-list` שחייב מערך) |

---

## מיפוי קובץ נבדק ← קובץ בדיקה

| קובץ מקור | נבדק ב- |
|---|---|
| `src/lib/availability/blocking.ts` | `src/lib/availability/blocking.test.ts` (יחידה) + `src/app/api/dashboard/rooms/route.test.ts` (אינטגרציה, דרך ה-route) |
| `src/lib/dashboard/calendarDates.ts` | `src/lib/dashboard/calendarDates.test.ts` |
| `src/app/api/dashboard/rooms/route.ts` | `src/app/api/dashboard/rooms/route.test.ts` |
| `src/app/api/dashboard/bookings/route.ts` | `src/app/api/dashboard/bookings/route.test.ts` |
| `src/lib/bookings/bookingOwnership.ts` | `src/lib/bookings/bookingOwnership.test.ts` + `src/app/api/dashboard/bookings/route.test.ts` |
| `src/lib/dashboard/minStay.ts` / `src/lib/pricing/minStayRuleStore.ts` | `src/lib/dashboard/minStay.test.ts` + `src/lib/pricing/minStayRuleStore.test.ts` + `src/app/api/dashboard/min-stay-rule/route.test.ts` |
| `src/lib/beds24/calendar.ts` / `src/lib/beds24/bookedNights.ts` / `src/lib/dates/isoDate.ts` | בדיקות היחידה שלהם + כל בדיקות המטמון, היומן ונתיב החדרים, שעוברות בלי שינוי |
| `src/lib/bookings/bookingSchemas.ts` | `src/lib/bookings/bookingSchemas.test.ts` + `src/app/api/dashboard/bookings/route.test.ts` |
| `src/lib/availability/sync.ts` | `src/lib/availability/sync.test.ts` + `src/app/api/dashboard/rooms/route.test.ts` (אימות חסימה ב-POST, סימון `unsynced` ב-GET) |
| `src/lib/availability/reconcile.ts` / `src/app/api/cron/block-sync/route.ts` | `src/lib/availability/reconcile.test.ts` + `src/app/api/cron/block-sync/route.test.ts` |
| `src/app/dashboard/components/UnsyncedBlocksBanner.tsx` / `src/lib/dashboard/unsyncedBlocks.ts` | `e2e/unsynced-blocks-banner.spec.ts` + `src/lib/dashboard/unsyncedBlocks.test.ts` |
| `src/app/dashboard/components/CalendarPricing.tsx` | `e2e/calendar-blocking.spec.ts` (זרימת המשתמש) + בעקיפין דרך `calendarDates.test.ts` (הלוגיקה שחולצה ממנו) |
| `src/app/dashboard/DashboardClient.tsx` | `e2e/mobile-calendar-loader.spec.ts` (לודר כפול במובייל מול דסקטופ) |
| `src/app/dashboard/components/ReservationsTable.tsx` | `e2e/reservation-call-icon.spec.ts` (צבע אייקון שיחה בהצגת הזמנות) |
| `src/components/PasswordInput.tsx` / `src/app/HomeLanding.tsx` | `e2e/login-password-toggle.spec.ts` (הצגת/הסתרת סיסמה במסך ההתחברות) |
| `src/components/dashboardNav.ts` | `src/components/dashboardNav.test.ts` (יחידה) + `e2e/hide-digital-checkin-nav.spec.ts` (סיידבר דסקטופ + מגירת מובייל) |
| `src/app/dashboard/customers/CustomersClient.tsx` | `e2e/customers-light-theme.spec.ts` (פלטת צבעים בהירה, ניגודיות טקסט) |
| `src/lib/availability/cache.ts` (`refreshRoomCache`) | מכוסה דרך תרחיש ה-round-trip ב-`rooms/route.test.ts`, ודרך `public/calendar/route.test.ts` (קריאה מ-cache-first) ו-`processor.integration.test.ts` (רענון מ-webhook) |
| `src/app/api/public/calendar/route.ts` | `src/app/api/public/calendar/route.test.ts` |
| `src/lib/webhook/processor.ts` (`maybeRefreshCache`) | `src/lib/webhook/processor.integration.test.ts` |
| `src/lib/db/users.ts` (`getUserBeds24Tokens`) | מכוסה בעקיפין דרך `processor.integration.test.ts` (מדומה עם `vi.mock`) |
| `src/lib/db/users.ts` (`getUsersWithBeds24Access`, `getOwnerInfoByPropertyRoom`) | `src/lib/db/users.test.ts` |
| `src/lib/supabase/env.ts` / `server.ts` | `src/lib/supabase/env.test.ts` |
| `src/lib/notifications/ownerPhones.ts` (`buildOwnerPhoneList`, `sendWhatsAppToAll`) | `src/lib/notifications/ownerPhones.test.ts` |
| `src/lib/reviewReminders/message.ts` | `src/lib/reviewReminders/message.test.ts` |
| `src/lib/reviewReminders/dateUtils.ts` | `src/lib/reviewReminders/dateUtils.test.ts` |
| `src/lib/reviewReminders/service.ts` | `src/lib/reviewReminders/service.test.ts` |
| `src/app/api/cron/review-reminders/route.ts` | `src/app/api/cron/review-reminders/route.test.ts` |
| `src/app/api/dashboard/review-reminders/test-send/route.ts` | `src/app/api/dashboard/review-reminders/test-send/route.test.ts` |
| `src/app/api/dashboard/review-reminders/send-now/route.ts` | `src/app/api/dashboard/review-reminders/send-now/route.test.ts` |

## פערים / מועמדים לבדיקות עתידיות

- ה-E2E מכסה תרחיש "מאושר" (happy path) אחד בלבד — בכוונה (ר' `TESTING.md`, "Suite קטן ומהיר בכוונה"). תרחישי כשל (למשל Beds24 מחזיר שגיאה מה-`POST`) מכוסים ברמת האינטגרציה (`route.test.ts`) אך לא ב-E2E.
- אין עדיין בדיקה ל"dogpile" — כמה בקשות מקבילות ל-`/api/public/calendar` לאותו חדר כש-cache ישן, שכל אחת מהן מפעילה גם fetch חי וגם `refreshRoomCache` ברקע. אם זה יתברר כבעיה בפועל (עומס על Beds24 rate limits), שווה להוסיף דדופליקציה בסגנון `refreshPromise` שקיים כבר ב-`tokenManager.ts`.
