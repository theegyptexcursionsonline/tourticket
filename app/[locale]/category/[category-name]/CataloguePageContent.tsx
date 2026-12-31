// Pure loader + renderer for catalogue pages (AttractionPage, pageType
// 'category'), shared by the fixed /category/{slug} route and the urlType
// resolver (renderContentMatch) so a catalogue page renders identically at
// whichever URL shape its admin chose.
import React, { cache } from 'react';
import { Metadata } from 'next';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import AttractionPageTemplate from '@/components/AttractionPageTemplate';
import { CategoryPageData } from '@/types';
import dbConnect from '@/lib/dbConnect';
import AttractionPageModel from '@/lib/models/AttractionPage';
import { localizeParentPage, prefetchParentPage } from '@/lib/content/localizeParentPage';
import { localizeEntityFields } from '@/lib/i18n/contentLocalization';
import {
  ATTRACTION_PAGE_LOCALIZED_FIELDS,
  resolveAttractionPageCards,
  resolveLinkedPageCards,
} from '@/lib/attractionPages/pageContent';
import { withoutTranslations } from '@/lib/content/storefrontTourPayload';
import { joinOne, readCategoryNames } from '@/lib/content/taxonomyRead';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { PUBLIC_CONTENT_FILTER } from '@/lib/content/publicContentFilter';
import { explicitContentLocales, metadataAlternates } from '@/lib/i18n/seoAlternates';
import { titleWithoutPastYear } from '@/lib/seo/titleYear';

// The page's head and its body need the same record: one read per visit, never kept for the next.
const readCataloguePage = cache(async (slug: string, locale: string) => {
  await dbConnect();
  const names = readCategoryNames();
  names.catch(() => undefined); // awaited below, with the page
  const stored = await AttractionPageModel.findOne({
    slug,
    pageType: 'category',
    ...DEFAULT_TENANT_FILTER,
    ...PUBLIC_CONTENT_FILTER,
  })
    .lean();
  if (!stored) return null;
  const page = { ...stored, categoryId: joinOne(await names, stored.categoryId) };

  // Localize the page's own content (translations added with the unified
  // Pages section), then the linked category's fields below.
  const localized = localizeEntityFields(
    JSON.parse(JSON.stringify(page)) as Record<string, unknown>,
    locale,
    ATTRACTION_PAGE_LOCALIZED_FIELDS
  ) as Record<string, unknown>;

  if (localized.categoryId && typeof localized.categoryId === 'object') {
    localized.categoryId = localizeEntityFields(
      localized.categoryId as Record<string, unknown>,
      locale,
      ['name', 'description', 'longDescription', 'metaTitle', 'metaDescription']
    );
  }
  return { page, localized };
});

export async function getCataloguePage(slug: string, locale: string, parentSlug?: string): Promise<CategoryPageData | null> {
  try {
    await dbConnect();
    // The parent read runs alongside the page read, not after it.
    const parentPrefetch = prefetchParentPage(parentSlug, locale);
    const found = await readCataloguePage(slug, locale);
    if (!found) return null;

    const { page, localized } = found;
    const [{ tours, totalTours }, linkedPages, parentPage] = await Promise.all([
      resolveAttractionPageCards(page as unknown as Parameters<typeof resolveAttractionPageCards>[0], locale),
      resolveLinkedPageCards(page as unknown as Parameters<typeof resolveLinkedPageCards>[0], locale),
      localizeParentPage(localized.parentPage as Parameters<typeof localizeParentPage>[0], locale, parentPrefetch),
    ]);

    return { ...withoutTranslations(localized), parentPage, tours, totalTours, linkedPages } as unknown as CategoryPageData;
  } catch (error) {
    // Not "page not found": the read failed, and the page may well exist.
    console.error('Error fetching category page:', error);
    throw error;
  }
}

export async function renderCataloguePage(slug: string, locale: string, parentSlug?: string): Promise<React.ReactElement | null> {
  const page = await getCataloguePage(slug, locale, parentSlug);
  if (!page) return null;

  return (
    <>
      <Header />
      <AttractionPageTemplate
        page={page}
        urlType="category"
        linkedPages={page.linkedPages || []}
      />
      <Footer />
    </>
  );
}

export async function getCataloguePageMetadata(
  slug: string,
  locale: string,
  canonicalPath?: string,
): Promise<Metadata | null> {
  const page = (await readCataloguePage(slug, locale))?.localized as unknown as CategoryPageData | undefined;
  if (!page) return null;

  const title = titleWithoutPastYear(page.metaTitle || page.title);
  return {
    title,
    description: page.metaDescription || page.description,
    keywords: page.keywords?.join(', '),
    openGraph: {
      title,
      description: page.metaDescription || page.description,
      images: [page.heroImage],
      type: 'website',
    },
    alternates: metadataAlternates(
      locale,
      canonicalPath || `/category/${page.slug}`,
      explicitContentLocales(page, ['title', 'description']),
    ),
  };
}
