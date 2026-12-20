import { notFound } from 'next/navigation'
import PublishedSite from '@/components/landing-templates/PublishedSite'
import { loadPublishedSiteNights } from '@/lib/landingBuilder/availability/serverAvailability'
import { findPublishedDraft } from '@/lib/landingBuilder/persistence/findPublishedDraft'
import { parseStayDeepLink, type SearchParams } from '@/lib/landingBuilder/stayDeepLink'
import { createServerClient } from '@/lib/supabase/server'
import LandingPageClient from './LandingPageClient'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ site: string }>
  searchParams: Promise<SearchParams>
}

export default async function SitePage({ params, searchParams }: PageProps) {
  const { site } = await params
  const publishedDraft = await findPublishedDraft(site)
  if (publishedDraft) {
    return (
      <PublishedSite
        draft={publishedDraft}
        nights={await loadPublishedSiteNights(site)}
        initialStay={parseStayDeepLink(await searchParams)}
      />
    )
  }

  const supabase = createServerClient()
  
  // קבל את הדף
  const { data: landingPage, error: pageError } = await supabase
    .from('landing_pages')
    .select('*')
    .eq('subdomain', site)
    .single()
  
  if (pageError || !landingPage) {
    notFound()
  }
  
  // קבל את כל ה-sections
  const { data: sections } = await supabase
    .from('landing_sections')
    .select('*')
    .eq('landing_page_id', landingPage.id)
    .eq('is_visible', true)
    .order('order_index')
  
  // קבל את כל התמונות
  const { data: images } = await supabase
    .from('landing_images')
    .select('*')
    .eq('landing_page_id', landingPage.id)
    .order('order_index')
  
  return (
    <LandingPageClient 
      landingPage={landingPage} 
      sections={sections || []} 
      images={images || []}
    />
  )
}
