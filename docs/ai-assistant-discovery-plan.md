# AI assistants answering guests and leading them to book

Status: first release (tasks 1, 2, 4, 6) implemented; the rest planned. Last updated 2026-12-20.

## What the first release does

- `structuredData.ts` renders schema.org `LodgingBusiness` JSON-LD on every
  published site: location, amenities, occupancy, contact, the lowest
  bookable nightly price and a `ReserveAction` with the deep-link template.
- `[site]/page.tsx` loads the site's availability on the server (capped at
  `SERVER_RENDER_AVAILABILITY_TIMEOUT_MS`) and hands it to the widget's query
  as initial data, so the real "from" price and the priced calendar are in
  the HTML. On timeout / failure the browser fetch works as before. This
  replaces the separate "facts block" idea in task 2: no template change.
- `?checkin=YYYY-MM-DD&checkout=YYYY-MM-DD&guests=N` (`stayDeepLink.ts`)
  opens the widget on that stay; a stay over a booked night is dropped once
  availability is known; `guests` is added to the WhatsApp / email inquiry.
- `{site}.hostly.co.il/robots.txt` and `/sitemap.xml` are served per site
  (`src/app/[site]/robots.txt`, `src/app/[site]/sitemap.xml`), with the AI
  crawlers listed explicitly.

## Goal

A prospective guest asks Meta's assistant (Muse / Meta AI, in Facebook,
Instagram, WhatsApp or meta.ai) something like "a cabin in the Galilee for 2
nights next weekend with a hot tub". The assistant should know a Hostly
property fits, answer with correct facts, and hand the guest a link that opens
the property's booking widget with the dates already filled in.

## What we can and cannot control

- There is no public way (known to us as of this date) to register a business
  or a booking tool directly inside Meta's assistant. It answers from web
  search results, Meta's own crawlers, and content on Facebook / Instagram
  pages. **Verify again before starting** — if Meta opens an agent / tools
  programme, phase 4 becomes the main path.
- So the work is to make every property site the best possible source for an
  AI assistant: crawlable, machine-readable, with facts on the page and a
  deep link to booking. The same work serves ChatGPT, Gemini, Google AI
  Overviews and Perplexity, so it is not Meta-specific risk.
- Separately, Meta offers business AI agents inside WhatsApp / Messenger for a
  business account. Availability in Israel and how it gets business data must
  be checked (phase 0). It is a configuration task, not development.

## Current state (checked 2026-12-20)

| Area | State | Gap |
|------|-------|-----|
| Site per property | `{sub}.hostly.co.il` via `src/proxy.ts` -> `src/app/[site]` | — |
| Meta tags | `buildPublishedSiteMetadata` (title, description, Open Graph, canonical) | No structured data |
| Structured data (JSON-LD) | None | Assistants cannot reliably extract location, capacity, amenities, price, rating |
| Prices / availability | Loaded client-side by `PublicSiteAvailability` / `BookingWidget` | Crawlers that do not run JS see no price or availability |
| `sitemap.ts` | Only the main app URLs | Customer sites are not listed |
| `robots.txt` | Static, `Allow: /`, sitemap points to the main domain | Same file on every subdomain; no per-site sitemap |
| Booking deep link | None | An assistant cannot link to "these dates, this many guests" |
| Attribution | None | No way to know if a booking came from an AI assistant |
| Public data API | `/api/public/*` requires an owner API key | Nothing an external agent can call anonymously |

## Phases

### Phase 0 — Meta-side setup (owner / ops, no code)

1. Each property has a Facebook page and Instagram profile that link to its
   Hostly site (consistent name, address, phone).
2. Check whether Meta business AI in WhatsApp / Messenger is available for
   Israeli businesses, and what data source it uses (page info, website URL,
   catalogue). Record the answer here.

### Phase 1 — Make each site machine-readable (core, highest value)

1. **JSON-LD builder** — `src/lib/landingBuilder/publishing/structuredData.ts`
   - Pure function `buildLodgingStructuredData(draft, facts)` returning a
     schema.org `VacationRental` (or `LodgingBusiness` for multi-unit) with
     name, description, address, geo, images, amenities (`amenityFeature`),
     occupancy, check-in / check-out times, contact, `priceRange` and a
     "from" `Offer`, `aggregateRating` / `review` when we have reviews.
   - Validate the output shape with Zod; unit tests with fixture drafts.
   - Rendered as `<script type="application/ld+json">` in `PublishedSite`
     (server component — keep it out of the client widget).
2. **Server-rendered facts** — a short, plain-text block on the page: "from
   ₪X per night", minimum stay, max guests, rooms, key amenities, policies,
   area. Data from the existing pricing / min-stay modules, cached.
3. **FAQ section** in the landing builder (owner-editable, with sensible
   defaults) rendered as text plus `FAQPage` JSON-LD. Assistants quote FAQs
   heavily.
4. **Per-site sitemap and robots** — serve `robots.txt` and `sitemap.xml`
   per host (route handlers that read the host the proxy rewrote), listing the
   site URL and its sections; keep the main-domain sitemap for the app.
   Explicitly allow AI crawlers (Meta-ExternalAgent, Meta-ExternalFetcher,
   facebookexternalhit, OAI-SearchBot, GPTBot, Google-Extended, PerplexityBot,
   ClaudeBot) — currently allowed implicitly by `*`, make it explicit so a
   future blanket rule does not block them.
5. **`/llms.txt` per site** — a plain summary of the property with the booking
   deep-link format.

### Phase 2 — Lead the guest to booking

1. **Deep link** — `https://{site}/?checkin=YYYY-MM-DD&checkout=YYYY-MM-DD&guests=N`
   - Parse and validate with Zod in a pure helper
     (`src/lib/landingBuilder/booking/deepLink.ts`); invalid params are
     ignored, never an error page.
   - `BookingWidget` starts with those dates selected and shows the quote.
   - Document the format in JSON-LD (`potentialAction` / `ReserveAction`
     with a URL template) and in `llms.txt`.
2. **Attribution** — record `utm_source` / referrer (meta.ai,
   facebook.com, chatgpt.com, …) with the inquiry or booking, so the owner
   dashboard can show "came from an AI assistant".
3. **Crawler visibility log** — count hits per AI user agent per site (cheap
   middleware log or Vercel log drain) to confirm Meta actually reads us.

### Phase 3 — Public, read-only availability for agents (optional)

An anonymous, cached, rate-limited endpoint per site, e.g.
`GET https://{site}/api/availability?from=&to=&guests=`, returning available
dates and a price quote (Airbnb-style multipliers do not apply — this is the
direct price). Reuses `src/lib/availability` and `src/lib/pricing`; Zod on
input and output; no booking or guest data exposed. Publish an OpenAPI
description so agent platforms can use it.

### Phase 4 — Agent tools (when a platform supports it)

Expose the same capabilities as tools — `search_availability`, `get_quote`,
`create_inquiry` — through an MCP server / OpenAPI action. Works today for
ChatGPT and Claude style agents; becomes the Meta path if Meta opens tool
access. `create_inquiry` goes through the existing inquiry flow (WhatsApp to
the owner), not direct payment.

## Task breakdown

| # | Task | Main files | Tests |
|---|------|-----------|-------|
| 1 | JSON-LD builder + render in `PublishedSite` | `publishing/structuredData.ts`, `PublishedSite.tsx` | Vitest unit, Schema validator check |
| 2 | Server-rendered facts block | landing templates, pricing / min-stay readers | Vitest unit for the facts selector |
| 3 | FAQ section in builder + `FAQPage` JSON-LD | landing builder types, wizard step, templates | Vitest unit, Playwright wizard step |
| 4 | Per-host `robots.txt` / `sitemap.xml` | new route handlers, `src/proxy.ts` | Vitest route tests |
| 5 | Per-site `llms.txt` | new route handler | Vitest route test |
| 6 | Booking deep link | `booking/deepLink.ts`, `BookingWidget.tsx` | Vitest parser, Playwright deep-link E2E |
| 7 | Source attribution on inquiries / bookings | inquiry + booking routes, migration, dashboard | Vitest unit + route tests |
| 8 | AI crawler hit log | proxy / logging | Vitest unit |
| 9 | Public availability endpoint + OpenAPI | `src/app/[site]/api/availability` (or similar) | Vitest route tests, rate-limit test |
| 10 | MCP / tools server | new module over task 9 | Vitest tool tests |

Tasks 1, 2, 4 and 6 are the minimum useful release. 3, 5, 7 and 8 complete
phase 1–2. 9 and 10 wait for a platform worth targeting.

## Risks

- **No guarantee Meta's assistant will surface a given property** — we
  improve the odds and measure (tasks 7–8), we cannot force it.
- **Stale prices** in text / JSON-LD. Show "from" prices and the real quote
  only in the widget; refresh the cached facts with the existing availability
  sync.
- **Privacy** — public endpoints return dates and prices only, never bookings
  or guest data.
- **Subdomain hygiene** — the known todo in `site-publishing.md` (dashboard /
  admin reachable on customer subdomains) should be closed before inviting
  more crawler traffic.
