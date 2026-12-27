// Pure tour-detail renderer (no URL resolution). Route entry points decide
// whether a given URL should render this or 301-redirect to the tour's
// canonical path; they call renderTourDetail() only when it should render.
import React, { cache } from 'react';
import { Metadata } from 'next';
import dbConnect from '@/lib/dbConnect';
import Tour from '@/lib/models/Tour';
import { PUBLIC_REVIEW_FIELDS, PUBLIC_REVIEW_FILTER, toPublicReview } from '@/lib/reviews/publicReviews';
import Review from '@/lib/models/Review';
import Header2 from '@/components/Header2';
import Footer from '@/components/Footer';
import TourDetailClientPage from './TourDetailClientPage';
import { ITour } from '@/lib/models/Tour';
import { localizeEntityFields, localizeReferences } from '@/lib/i18n/contentLocalization';
import { localizeTour } from '@/lib/i18n/localizeTour';
import {
  selectLocalizedTourCandidate,
  selectLocalizedTours,
} from '@/lib/i18n/localizedCollections';
import { getStopSaleDatesForTour } from '@/lib/stopSaleFetcher';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { PUBLIC_CONTENT_FILTER } from '@/lib/content/publicContentFilter';
import { explicitContentLocales, metadataAlternates } from '@/lib/i18n/seoAlternates';
import { localizeHtmlLinks } from '@/lib/i18n/localizeHtmlLinks';
import type { Review as ReviewData } from '@/types';
import TourSchema from '@/components/schema/TourSchema';
import ContextualDiscoveryLinks from '@/components/seo/ContextualDiscoveryLinks';
import { localizedContentPath } from '@/lib/content/contentUrl';

const localizeTourFields = (tour: ITour, locale: string) =>
  localizeTour(tour as unknown as Record<string, unknown>, locale) as unknown as ITour;

const localizeTaxonomyFields = (entity: unknown, locale: string, fields: string[]) =>
  localizeEntityFields(entity as Record<string, unknown>, locale, fields);

const getEntityId = (value: unknown): string | undefined => {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (typeof value !== 'object' || value === null || !('_id' in value)) return undefined;
  return value._id == null ? undefined : String(value._id);
};

async function readTourBySlug(slug: string, locale: string): Promise<{ tour: ITour; reviews: ReviewData[] } | null> {
  try {
    await dbConnect();

    const baseTour = await Tour.findOne({ slug, ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER })
      .populate({
        path: 'destination',
        select: 'name slug urlType parentPage translations',
        match: { ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER },
      })
      .populate({
        path: 'category',
        select: 'name slug urlType parentPage translations',
        match: { ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER },
      })
      .lean();

    if (!baseTour && !locale.startsWith('de')) {
      return null;
    }

    let selectedTour = JSON.parse(JSON.stringify(baseTour || null)) as Record<string, unknown> | null;

    if (locale.startsWith('de')) {
      const localizedTourMatches = await Tour.find({
        slug,
        ...DEFAULT_TENANT_FILTER,
        ...PUBLIC_CONTENT_FILTER,
      })
        .populate({
          path: 'destination',
          select: 'name slug urlType parentPage translations',
          match: { ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER },
        })
        .populate({
          path: 'category',
          select: 'name slug urlType parentPage translations',
          match: { ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER },
        })
        .lean();

      selectedTour = selectLocalizedTourCandidate(
        JSON.parse(JSON.stringify(localizedTourMatches)) as Record<string, unknown>[],
        locale
      );
    }

    const tour = selectedTour as ITour | null;
    if (!tour) {
      return null;
    }

    const reviews = await Review.find({ tour: tour._id, ...PUBLIC_REVIEW_FILTER })
      .select(PUBLIC_REVIEW_FIELDS)
      .sort({ createdAt: -1 })
      .lean();

    return {
      tour: JSON.parse(JSON.stringify(tour)),
      // Sent to the browser: public fields only, never the reviewer's address.
      reviews: JSON.parse(JSON.stringify(reviews.map(toPublicReview))) as ReviewData[]
    };
  } catch (error) {
    console.error(`[TourDetail] Error loading tour "${slug}":`, error);
    throw error;
  }
}

// The page's head and its body need the same trip. One read per request, never kept for the
// next one: prices and availability stay as fresh as before.
export const getTourBySlug = cache(readTourBySlug);

/** The page is written in one language; the other four stay on the server (they were most of its data). */
const spoken = <T,>(entry: T): T => (entry && typeof entry === 'object' ? { ...entry, translations: undefined } : entry);

async function getRelatedTours(
  categoryIds: unknown,
  currentTourId: string,
  locale: string
): Promise<ITour[]> {
  await dbConnect();

  let categoryIdArray: string[] = [];
  if (Array.isArray(categoryIds)) {
    categoryIdArray = categoryIds.map(getEntityId).filter((id): id is string => Boolean(id));
  } else if (categoryIds) {
    const catId = getEntityId(categoryIds);
    if (catId) categoryIdArray = [catId];
  }

  if (categoryIdArray.length === 0) {
    return [];
  }

  const baseRelatedTours = await Tour.find({
    category: { $in: categoryIdArray },
    _id: { $ne: currentTourId },
    ...PUBLIC_CONTENT_FILTER,
    ...DEFAULT_TENANT_FILTER,
  })
    .populate('destination', 'name slug translations')
    .populate('category', 'name translations')
    // Of the translations, only this page's language: whole records are large.
    .select('title slug urlType parentPage image discountPrice originalPrice discountPercent pricingSummary bookingOptions.price bookingOptions.type bookingOptions.applyTourDiscount bookingOptions.timeSlots.price duration destination category rating reviewCount tags translations.' + locale)
    .limit(3)
    .lean();

  const serializedBaseRelatedTours = JSON.parse(JSON.stringify(baseRelatedTours)) as Record<string, unknown>[];
  const candidateSlugs = serializedBaseRelatedTours
    .map((tour) => String(tour.slug || ''))
    .filter(Boolean);

  let serializedRelatedCandidates = serializedBaseRelatedTours;

  if (locale.startsWith('de') && candidateSlugs.length > 0) {
    const localizedRelatedTours = await Tour.find({
      category: { $in: categoryIdArray },
      _id: { $ne: currentTourId },
      ...DEFAULT_TENANT_FILTER,
      ...PUBLIC_CONTENT_FILTER,
      slug: { $in: candidateSlugs },
    })
      .populate('destination', 'name slug translations')
      .populate('category', 'name slug translations')
      .select('title slug image discountPrice originalPrice discountPercent pricingSummary bookingOptions.price bookingOptions.type bookingOptions.applyTourDiscount bookingOptions.timeSlots.price duration destination category rating reviewCount tags translations tenantId')
      .lean();

    serializedRelatedCandidates = JSON.parse(JSON.stringify(localizedRelatedTours)) as Record<string, unknown>[];
  }

  return selectLocalizedTours(
    serializedRelatedCandidates.filter((tour) => candidateSlugs.includes(String(tour.slug || ''))),
    locale
  ) as unknown as ITour[];
}

// Metadata for a tour, with the canonical path supplied by the calling route
// (so /tour/x, /experience/x and /x all advertise the right canonical URL).
export async function getTourMetadata(slug: string, locale: string, canonicalPath: string): Promise<Metadata | null> {
  const result = await getTourBySlug(slug, locale);
  if (!result) return null;

  const localizedTour = localizeTourFields(result.tour, locale);
  const destination = typeof localizedTour.destination === 'object'
    ? localizedTour.destination as unknown as { name?: string }
    : null;

  return {
    title: localizedTour.metaTitle || `${localizedTour.title} | ${destination?.name || 'Travel'} Tours`,
    description: localizedTour.metaDescription || localizedTour.description,
    keywords: localizedTour.keywords || [localizedTour.title, destination?.name].filter((keyword): keyword is string => Boolean(keyword)),
    alternates: metadataAlternates(
      locale,
      canonicalPath,
      explicitContentLocales(result.tour, ['title', 'description']),
    ),
    openGraph: {
      title: localizedTour.title,
      description: localizedTour.description,
      images: localizedTour.image ? [{ url: localizedTour.image, alt: localizedTour.title }] : [],
      type: 'website',
    },
  };
}

export async function renderTourDetail(slug: string, locale: string): Promise<React.ReactElement | null> {
  const result = await getTourBySlug(slug, locale);
  if (!result) return null;

  const { tour, reviews } = result;

  const tourIdString = String(tour._id || '');
  const [relatedToursResult, initialStopSaleDates] = await Promise.all([
    getRelatedTours(tour.category, tourIdString, locale).catch((error) => {
      console.error(`[TourDetail] Failed to load related tours for: ${slug}`, error);
      return [] as ITour[];
    }),
    getStopSaleDatesForTour(tourIdString, 6),
  ]);
  const relatedTours: ITour[] = relatedToursResult;

  // A copy: the trip read above is shared with the page's head.
  const localizedTour = { ...localizeTourFields(tour, locale) } as ITour;

  if (localizedTour.destination && typeof localizedTour.destination === 'object') {
    localizedTour.destination = localizeTaxonomyFields(
      localizedTour.destination as unknown,
      locale,
      ['name', 'description', 'country', 'metaTitle', 'metaDescription']
    ) as unknown as ITour['destination'];
  }

  localizedTour.category = localizeReferences(
    localizedTour.category, locale, ['name', 'description', 'longDescription', 'metaTitle', 'metaDescription'],
  ) as ITour['category'];

  if (typeof localizedTour.longDescription === 'string') {
    localizedTour.longDescription = localizeHtmlLinks(localizedTour.longDescription, locale);
  }
  if (typeof localizedTour.description === 'string') {
    localizedTour.description = localizeHtmlLinks(localizedTour.description, locale);
  }

  const destinationRecord = localizedTour.destination && typeof localizedTour.destination === 'object'
    ? localizedTour.destination as unknown as { name?: string; slug?: string; urlType?: string; parentPage?: { slug?: string } | null }
    : null;
  const categoryRecords = (Array.isArray(localizedTour.category)
    ? localizedTour.category
    : [localizedTour.category])
    .filter(Boolean)
    .filter((category) => typeof category === 'object') as unknown as Array<{
      name?: string;
      slug?: string;
      urlType?: string;
      parentPage?: { slug?: string } | null;
    }>;
  const contextualLinks = [
    ...(destinationRecord?.slug && destinationRecord.name
      ? [{
          label: destinationRecord.name,
          href: localizedContentPath(
            'destination',
            destinationRecord.slug,
            destinationRecord.urlType,
            locale,
            null,
            destinationRecord.parentPage?.slug,
          ),
        }]
      : []),
    ...categoryRecords
      .filter((category) => category.slug && category.name)
      .map((category) => ({
        label: String(category.name),
        href: localizedContentPath(
          'category',
          String(category.slug),
          category.urlType,
          locale,
          null,
          category.parentPage?.slug,
        ),
      })),
  ];

  const localizedRelatedTours = relatedTours.map((relatedTour) => {
    const localizedRelated = localizeTourFields(relatedTour, locale);

    if (localizedRelated.destination && typeof localizedRelated.destination === 'object') {
      localizedRelated.destination = localizeTaxonomyFields(
        localizedRelated.destination as unknown,
        locale,
        ['name', 'description', 'country', 'metaTitle', 'metaDescription']
      ) as unknown as ITour['destination'];
    }

    localizedRelated.category = localizeReferences(localizedRelated.category, locale, ['name']) as ITour['category'];

    // The card is written; the translations it came from stay on the server.
    return { ...localizedRelated, translations: undefined } as unknown as ITour;
  });

  const visibleTour = {
    ...spoken(localizedTour),
    destination: spoken(localizedTour.destination),
    category: Array.isArray(localizedTour.category) ? localizedTour.category.map(spoken) : spoken(localizedTour.category),
  } as ITour;

  return (
    <>
      <TourSchema tour={localizedTour} reviews={reviews} locale={locale} />
      <Header2 startSolid />
      {/* A tour also renders at the site root when its slug resolves there, so
          the URL cannot identify one. Declaring the page type here lets
          transactional-page behaviour (such as suppressing the floating trip
          search) key off the page itself rather than guessing from the path. */}
      <div data-page-type="tour">
        <TourDetailClientPage
          tour={visibleTour}
          relatedTours={localizedRelatedTours}
          initialReviews={reviews}
          initialStopSaleDates={initialStopSaleDates}
        />
      </div>
      <ContextualDiscoveryLinks locale={locale} links={contextualLinks} />
      <Footer />
    </>
  );
}
