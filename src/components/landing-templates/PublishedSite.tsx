import type { ServerRenderedNights } from '@/lib/landingBuilder/availability/siteAvailability'
import { buildLodgingStructuredData, serializeJsonLd } from '@/lib/landingBuilder/publishing/structuredData'
import { buildPreviewModel } from '@/lib/landingBuilder/selectors'
import type { StayDeepLink } from '@/lib/landingBuilder/stayDeepLink'
import type { LandingDraft } from '@/lib/landingBuilder/types'
import PublicSiteAvailability from './booking/PublicSiteAvailability'
import TemplateRenderer from './TemplateRenderer'
import './landing-reset.css'

interface PublishedSiteProps {
  draft: LandingDraft
  /** Cached nights, so prices are in the HTML; null leaves loading to the browser. */
  nights: ServerRenderedNights | null
  initialStay: StayDeepLink | null
}

/** Guest-facing page for a published wizard site; `@container` drives the templates' responsive classes. */
export default function PublishedSite({ draft, nights, initialStay }: PublishedSiteProps) {
  return (
    <main className="site-builder @container min-h-dvh" dir="rtl">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildLodgingStructuredData(draft, nights?.nights ?? null)) }}
      />
      <PublicSiteAvailability address={draft.siteAddress} initialNights={nights} initialStay={initialStay}>
        <TemplateRenderer model={buildPreviewModel(draft)} />
      </PublicSiteAvailability>
    </main>
  )
}
