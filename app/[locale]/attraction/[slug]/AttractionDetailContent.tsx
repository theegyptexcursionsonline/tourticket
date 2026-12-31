// Pure renderer + metadata for attraction/landing pages ("Pages" in the
// admin). Every URL shape (default /attraction, direct, /tour, /experience,
// /destination) funnels through here via renderContentMatch.
import React, { cache } from 'react';
import { Metadata } from 'next';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import AttractionLandingPage from '@/components/AttractionLandingPage';
import dbConnect from '@/lib/dbConnect';
import AttractionPageModel from '@/lib/models/AttractionPage';
import {
  ATTRACTION_PAGE_LOCALIZED_FIELDS,
  resolveAttractionPageCards,
  resolveLinkedPageCards,
} from '@/lib/attractionPages/pageContent';
import { localizeParentPage, prefetchParentPage } from '@/lib/content/localizeParentPage';
import { localizeEntityFields, localizeStructuredEntries } from '@/lib/i18n/contentLocalization';
import { attractionPageStructuredFields } from '@/lib/i18n/translationFields';
import { withoutTranslations } from '@/lib/content/storefrontTourPayload';
import { joinOne, readCategoryNames } from '@/lib/content/taxonomyRead';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { PUBLIC_CONTENT_FILTER } from '@/lib/content/publicContentFilter';
import { explicitContentLocales, metadataAlternates } from '@/lib/i18n/seoAlternates';
import { titleWithoutPastYear } from '@/lib/seo/titleYear';

type PageRecord = Record<string, unknown>;

// The page's head and its body need the same record: one read per visit, never kept for the next.
const readAttractionPage = cache(async (slug: string, locale: string) => {
  await dbConnect();
  const names = readCategoryNames();
  names.catch(() => undefined); // awaited below, with the page
  const stored = await AttractionPageModel.findOne({
    slug,
    pageType: 'attraction',
    ...DEFAULT_TENANT_FILTER,
    ...PUBLIC_CONTENT_FILTER,
  })
    .lean();
  if (!stored) return null;
  const page = { ...stored, categoryId: joinOne(await names, stored.categoryId) };

  const localized = localizeEntityFields(
    localizeStructuredEntries(JSON.parse(JSON.stringify(page)) as PageRecord, locale, attractionPageStructuredFields),
    locale,
    ATTRACTION_PAGE_LOCALIZED_FIELDS
  ) as PageRecord;
  return { page, localized };
});

/** Most addresses below a city are attraction pages: their record is read beside the address lookup. */
export function prefetchAttractionPage(slug: string, locale: string): void {
  // The same read serves the page; its error, if any, is raised there.
  readAttractionPage(slug, locale).catch(() => undefined);
}

async function getAttractionPageData(slug: string, locale: string, parentSlug?: string) {
  try {
    // The parent read runs alongside the page read, not after it.
    await dbConnect();
    const parentPrefetch = prefetchParentPage(parentSlug, locale);
    const found = await readAttractionPage(slug, locale);
    if (!found) return null;

    const { page, localized } = found;
    const [{ tours, totalTours }, linkedPages, parentPage] = await Promise.all([
      resolveAttractionPageCards(page as unknown as Parameters<typeof resolveAttractionPageCards>[0], locale),
      resolveLinkedPageCards(page as unknown as Parameters<typeof resolveLinkedPageCards>[0], locale),
      localizeParentPage((localized as { parentPage?: Parameters<typeof localizeParentPage>[0] }).parentPage, locale, parentPrefetch),
    ]);

    return { ...withoutTranslations(localized), parentPage, tours, totalTours, linkedPages } as
      PageRecord & { tours: unknown[]; totalTours: number };
  } catch (error) {
    // Not "page not found": the read failed, and the page may well exist.
    console.error('Error fetching attraction page:', error);
    throw error;
  }
}

export async function renderAttractionDetail(
  slug: string,
  locale: string,
  parentSlug?: string,
): Promise<React.ReactElement | null> {
  const page = await getAttractionPageData(slug, locale, parentSlug);
  if (!page) return null;

  type AttractionProps = React.ComponentProps<typeof AttractionLandingPage>;

  const attraction = {
    ...page,
    tours: page.tours ?? [],
    totalTours: page.totalTours ?? 0,
    reviews: page.reviews ?? [],
    showStats: page.showStats ?? true,
  } as unknown as AttractionProps['attraction'];

  return (
    <>
      <Header startSolid />
      <AttractionLandingPage
        attraction={attraction}
        linkedPages={(page.linkedPages as AttractionProps['linkedPages']) ?? []}
      />
      <Footer />
    </>
  );
}

export async function getAttractionMetadata(
  slug: string,
  locale: string,
  canonicalPath?: string
): Promise<Metadata | null> {
  const page = (await readAttractionPage(slug, locale))?.localized;
  if (!page) return null;

  const title = titleWithoutPastYear((page.metaTitle as string) || `${page.title} | Egypt Excursions Online`);
  const description = (page.metaDescription as string) || (page.description as string);
  const heroImage = page.heroImage as string | undefined;
  const canonical = canonicalPath || `/attraction/${page.slug}`;
  const alternates = metadataAlternates(
    locale,
    canonical,
    explicitContentLocales(page, ['title', 'description']),
  );

  return {
    title,
    description,
    keywords: Array.isArray(page.keywords) ? (page.keywords as string[]).join(', ') : undefined,
    openGraph: {
      title,
      description,
      images: heroImage ? [heroImage] : [],
      type: 'website',
      url: alternates.canonical,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: heroImage ? [heroImage] : [],
    },
    alternates,
    robots: { index: true, follow: true },
  };
}
