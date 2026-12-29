import { notFound, permanentRedirect } from 'next/navigation';
import { Metadata } from 'next';
import { notFoundTitle } from '@/lib/i18n/notFoundTitle';
import { requireRouteLocale } from '@/lib/i18n/routeLocale';
import { decideForSegment } from '@/lib/content/resolveContentBySlug';
import { legacyTenantTourUrl } from '@/lib/content/legacyTenantTourRedirect';
import { getTourBySlug } from './TourDetailContent';
import { prefetchAttractionPage } from '@/app/[locale]/attraction/[slug]/AttractionDetailContent';
import { renderContentMatch, getContentMatchMetadata } from '@/lib/content/renderContentMatch';

interface PageProps {
  params: Promise<{ locale: string; slug: string }>;
}

// Root-level detail URLs: /{slug}. Historically tours only; now also serves any
// destination/category an admin has switched to the "direct" URL type, and
// 301-redirects items that have moved to a prefixed URL type.
const SEGMENT = '';

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug, locale } = await params;
  requireRouteLocale(locale);
  const decision = await decideForSegment(slug, SEGMENT, locale);
  if (decision.action === 'render') {
    return (await getContentMatchMetadata(decision.match, locale)) || { title: await notFoundTitle(locale) };
  }
  return { title: await notFoundTitle(locale) };
}

// Skip static generation at build time; render on-demand with ISR caching.
export async function generateStaticParams() {
  return [];
}

export default async function RootDetailPage({ params }: PageProps) {
  const { slug, locale } = await params;
  requireRouteLocale(locale);
  // Most addresses here are trips: read it beside the lookup instead of after it. The same
  // read serves the page below; its error, if any, is raised there.
  if (!legacyTenantTourUrl(slug, locale)) {
    getTourBySlug(slug, locale).catch(() => undefined);
    prefetchAttractionPage(slug, locale); // the rest are attraction pages
  }
  const decision = await decideForSegment(slug, SEGMENT, locale);

  if (decision.action === 'redirect') {
    permanentRedirect(decision.to);
  }
  if (decision.action === 'notFound') {
    notFound();
  }

  const element = await renderContentMatch(decision.match, locale);
  if (!element) notFound();
  return element;
}

export const dynamic = 'force-dynamic';
export const dynamicParams = true;
