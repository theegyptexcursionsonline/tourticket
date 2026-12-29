import { notFound, permanentRedirect } from 'next/navigation';
import { Metadata } from 'next';
import { notFoundTitle } from '@/lib/i18n/notFoundTitle';
import { requireRouteLocale } from '@/lib/i18n/routeLocale';
import { decideForCityPath } from '@/lib/content/resolveContentBySlug';
import { prefetchAttractionPage } from '@/app/[locale]/attraction/[slug]/AttractionDetailContent';
import { renderContentMatch, getContentMatchMetadata } from '@/lib/content/renderContentMatch';

interface PageProps {
  params: Promise<{ locale: string; slug: string; child: string }>;
}

// City-nested detail URLs: /{city}/{slug}. Serves tours whose admin-selected
// URL type is `city` under their own destination's slug, and 301-redirects any
// other real tour slug to its canonical path (never a 404 for a guessed URL).

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug: city, child, locale } = await params;
  requireRouteLocale(locale);
  const decision = await decideForCityPath(city, child, locale);
  if (decision.action === 'render') {
    return (await getContentMatchMetadata(decision.match, locale)) || { title: await notFoundTitle(locale) };
  }
  return { title: await notFoundTitle(locale) };
}

// Skip static generation at build time; render on-demand with ISR caching.
export async function generateStaticParams() {
  return [];
}

export default async function CityDetailPage({ params }: PageProps) {
  const { slug: city, child, locale } = await params;
  requireRouteLocale(locale);
  prefetchAttractionPage(child, locale);
  const decision = await decideForCityPath(city, child, locale);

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
