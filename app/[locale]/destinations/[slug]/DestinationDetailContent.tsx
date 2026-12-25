// Pure destination-detail renderer (no URL resolution). Route entry points
// decide render-vs-redirect and call renderDestinationDetail() when it should
// render.
import React from 'react';
import { Metadata } from 'next';
import dbConnect from '@/lib/dbConnect';
import DestinationModel from '@/lib/models/Destination';
import TourModel from '@/lib/models/Tour';
import { PUBLIC_REVIEW_FILTER } from '@/lib/reviews/publicReviews';
import ReviewModel from '@/lib/models/Review';
import DestinationPageClient from './DestinationPageClient';
import DestinationSchema from '@/components/schema/DestinationSchema';
import { localizeEntityFields, localizeStructuredEntries } from '@/lib/i18n/contentLocalization';
import {
  selectLocalizedTaxonomyEntries,
  selectLocalizedTours,
} from '@/lib/i18n/localizedCollections';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { PUBLIC_CONTENT_FILTER } from '@/lib/content/publicContentFilter';
import { destinationStructuredFields } from '@/lib/i18n/translationFields';
import { explicitContentLocales, metadataAlternates } from '@/lib/i18n/seoAlternates';
import { localizeHtmlLinks } from '@/lib/i18n/localizeHtmlLinks';
import { buildContentBreadcrumbs } from '@/lib/content/breadcrumbs';
import { contentPath, localizedContentPath } from '@/lib/content/contentUrl';
import type { Category, Destination, Review, Tour } from '@/types';
import { unstable_cache } from 'next/cache';
import { toDestinationTourPayload } from '@/lib/content/storefrontTourPayload';

const DESTINATION_TOUR_SELECT = [
  'title', 'slug', 'urlType', 'parentPage', 'image', 'price',
  'discountPrice', 'originalPrice', 'discountPercent', 'pricingSummary',
  'duration', 'rating', 'reviewCount', 'reviews', 'bookings', 'isFeatured',
  'fullyBooked', 'spotsLeft', 'location', 'destination', 'category',
  'availability', 'bookingOptions', 'addOns', 'groupSize', 'maxGroupSize',
  'languages', 'instantConfirmation', 'meetingPoint', 'operatedBy',
  'revenueGuestPrices', 'tieredRefunds', 'tags', 'includes', 'highlights',
      'whatsIncluded', 'whatsNotIncluded', 'translations', 'language', 'tenantId', 'createdAt',
].join(' ');

export async function getDestinationMetadata(slug: string, locale: string, canonicalPath: string): Promise<Metadata | null> {
  const { destination, contentLocales } = await getPageData(slug, locale);

  if (!destination) return null;

  // Country is optional — never let a blank one print "undefined" in the title.
  const namePart = destination.country
    ? `${destination.name}, ${destination.country}`
    : String(destination.name);
  const title = destination.metaTitle
    ? String(destination.metaTitle)
    : `${namePart} - Tours & Activities | Egypt Excursions Online`;
  const description =
    typeof destination.metaDescription === 'string'
      ? destination.metaDescription
      : (destination.description as string)?.substring(0, 160) ||
        `Discover the best tours and activities in ${destination.name}`;

  return {
    title,
    description,
    alternates: metadataAlternates(
      locale,
      canonicalPath,
      contentLocales,
    ),
    openGraph: {
      title: namePart,
      description,
      images: destination.image ? [destination.image as string] : [],
      type: 'website',
    },
  };
}

async function loadDestinationPageData(slug: string, locale: string) {
  await dbConnect();

  // A trashed destination must not keep serving its page.
  const destinationMatches = await DestinationModel.find({
    slug,
    ...DEFAULT_TENANT_FILTER,
    ...PUBLIC_CONTENT_FILTER,
  })
    .select([
      'name', 'slug', 'urlType', 'breadcrumbLabel', 'parentPage', 'country',
      'region', 'image', 'images', 'imageMetadata', 'description',
      'longDescription', 'coordinates', 'highlights', 'thingsToDo',
      'localCustoms', 'bestTimeToVisit', 'gettingThere', 'gettingAround',
      'currency', 'timezone', 'visaRequirements', 'languagesSpoken',
      'emergencyNumber', 'averageTemperature', 'climate', 'weatherWarnings',
      'faqs', 'travelTips', 'bestDealTourIds', 'topTourIds', 'translations',
      'metaTitle', 'metaDescription',
    ].join(' '))
    .lean();
  if (destinationMatches.length === 0) {
    return {
      destination: null,
      destinationTours: [],
      allCategories: [],
      reviews: [],
      relatedDestinations: [],
      contentLocales: [],
    };
  }

  const serializedDestinationMatches = JSON.parse(JSON.stringify(destinationMatches)) as Record<string, unknown>[];
  const destinationCandidate = selectLocalizedTaxonomyEntries(
    serializedDestinationMatches,
    locale,
    [
      'name',
      'country',
      'region',
      'description',
      'longDescription',
      'bestTimeToVisit',
      'gettingThere',
      'gettingAround',
      'currency',
      'timezone',
      'climate',
      'visaRequirements',
      'languagesSpoken',
      'highlights',
      'thingsToDo',
      'localCustoms',
      'metaTitle',
      'metaDescription',
    ]
  )[0];

  if (!destinationCandidate) {
    return {
      destination: null,
      destinationTours: [],
      allCategories: [],
      reviews: [],
      relatedDestinations: [],
      contentLocales: [],
    };
  }

  const destinationIds = serializedDestinationMatches.map((destination) => String(destination._id));
  const baseDestinationTours = await TourModel.find({
    destination: { $in: destinationIds },
    ...DEFAULT_TENANT_FILTER,
    ...PUBLIC_CONTENT_FILTER,
  })
    .select(DESTINATION_TOUR_SELECT)
    .populate({
      path: 'destination',
      match: { ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER },
      select: 'name slug',
    })
    .populate({
      path: 'category',
      match: { ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER },
      select: 'name slug icon urlType parentPage translations',
    })
    .lean();

  const serializedBaseTours = JSON.parse(JSON.stringify(baseDestinationTours)) as Record<string, unknown>[];
  const candidateSlugs = serializedBaseTours
    .map((tour) => String(tour.slug || ''))
    .filter(Boolean);

  let serializedTourCandidates = serializedBaseTours;

  if (locale.startsWith('de') && candidateSlugs.length > 0) {
    const localizedTourMatches = await TourModel.find({
      destination: { $in: destinationIds },
      ...DEFAULT_TENANT_FILTER,
      ...PUBLIC_CONTENT_FILTER,
      slug: { $in: candidateSlugs },
    })
      .select(DESTINATION_TOUR_SELECT)
      .populate({
        path: 'destination',
        match: { ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER },
        select: 'name slug',
      })
      .populate({
        path: 'category',
        match: { ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER },
        select: 'name slug icon urlType parentPage translations',
      })
      .lean();

    serializedTourCandidates = JSON.parse(JSON.stringify(localizedTourMatches)) as Record<string, unknown>[];
  }

  const selectedDestinationTours = selectLocalizedTours(
    serializedTourCandidates.filter((tour) => candidateSlugs.includes(String(tour.slug || ''))),
    locale
  );

  const tourIds = selectedDestinationTours.map((tour) => String(tour._id));
  const reviews = await ReviewModel.find({
    tour: { $in: tourIds },
    ...PUBLIC_REVIEW_FILTER,
  })
    .select('rating title comment userName verified createdAt')
    .sort({ createdAt: -1 })
    .limit(6)
    .lean();

  const relatedDestinationsRaw = await DestinationModel.find({
    _id: { $nin: destinationIds },
    // Trashed destinations must never resurface here — this section is
    // where deleted test records reached customers (client report 2026-08-21).
    ...PUBLIC_CONTENT_FILTER,
    $and: [
      DEFAULT_TENANT_FILTER,
      {
        $or: [
          { country: String(destinationCandidate.country || '') },
          { featured: true }
        ]
      }
    ]
  })
    .select('name slug image description featured urlType parentPage translations')
    .limit(4)
    .lean();
  const relatedDestinationIds = relatedDestinationsRaw.map((destination) => destination._id);
  const relatedDestinationCounts = relatedDestinationIds.length > 0
    ? await TourModel.aggregate<{ _id: unknown; tourCount: number }>([
        {
          $match: {
            destination: { $in: relatedDestinationIds },
            ...DEFAULT_TENANT_FILTER,
            ...PUBLIC_CONTENT_FILTER,
          },
        },
        { $group: { _id: '$destination', tourCount: { $sum: 1 } } },
      ])
    : [];
  const relatedCountById = new Map(
    relatedDestinationCounts.map((row) => [String(row._id), row.tourCount]),
  );
  const relatedDestinations = relatedDestinationsRaw.map((destination) => ({
    ...destination,
    tourCount: relatedCountById.get(String(destination._id)) || 0,
  }));

  const serializedReviews = JSON.parse(JSON.stringify(reviews)) as Review[];
  const serializedRelatedDest = JSON.parse(JSON.stringify(relatedDestinations)) as Record<string, unknown>[];
  const relatedDestinationCountBySlug = new Map<string, number>();

  for (const destination of serializedRelatedDest as Record<string, unknown>[]) {
    const slug = String(destination.slug || '');
    if (!slug) continue;
    const count = Number(destination.tourCount) || 0;
    relatedDestinationCountBySlug.set(slug, Math.max(relatedDestinationCountBySlug.get(slug) || 0, count));
  }

  const localizedDestination = localizeEntityFields(localizeStructuredEntries(
    destinationCandidate,
    locale,
    destinationStructuredFields
  ), locale, [
    'name',
    'country',
    'region',
    'description',
    'longDescription',
    'bestTimeToVisit',
    'gettingThere',
    'gettingAround',
    'currency',
    'timezone',
    'climate',
    'visaRequirements',
    'languagesSpoken',
    'highlights',
    'thingsToDo',
    'localCustoms',
    'metaTitle',
    'metaDescription',
    'weatherWarnings',
  ]);

  // Temperatures live under averageTemperature but translate as flat strings,
  // so fold the localized values back into the shape the page renders.
  const tempBucket = (destinationCandidate as Record<string, unknown>).translations as
    | Record<string, Record<string, unknown>>
    | undefined;
  const localeTemps = locale === 'en' ? undefined : tempBucket?.[locale];
  if (localeTemps?.summerTemperature || localeTemps?.winterTemperature) {
    const source = (destinationCandidate as Record<string, unknown>).averageTemperature as
      | Record<string, unknown>
      | undefined;
    (localizedDestination as Record<string, unknown>).averageTemperature = {
      ...(source || {}),
      ...(localeTemps.summerTemperature ? { summer: localeTemps.summerTemperature } : {}),
      ...(localeTemps.winterTemperature ? { winter: localeTemps.winterTemperature } : {}),
    };
  }

  for (const field of ['longDescription', 'description'] as const) {
    const ld = localizedDestination as Record<string, unknown>;
    if (typeof ld[field] === 'string') {
      ld[field] = localizeHtmlLinks(ld[field] as string, locale);
    }
  }
  delete (localizedDestination as Record<string, unknown>).translations;

  const localizedTours = selectedDestinationTours.map((tour: Record<string, unknown>) => {
    const localizedTour = localizeEntityFields(tour, locale, [
      'title',
      'location',
      'duration',
      'includes',
      'highlights',
      'whatsIncluded',
      'tags',
    ]);
    if (localizedTour.category && typeof localizedTour.category === 'object') {
      localizedTour.category = localizeEntityFields(
        localizedTour.category as Record<string, unknown>,
        locale,
        ['name'],
      );
    }
    return toDestinationTourPayload(localizedTour);
  });

  const categoryById = new Map<string, Record<string, unknown>>();
  for (const tour of localizedTours) {
    const categories = Array.isArray(tour.category) ? tour.category : [tour.category];
    for (const category of categories) {
      if (!category || typeof category !== 'object') continue;
      const record = category as Record<string, unknown>;
      const id = String(record._id || '');
      if (id && !categoryById.has(id)) categoryById.set(id, record);
    }
  }
  const localizedCategories = Array.from(categoryById.values());

  const localizedRelatedDestinations = selectLocalizedTaxonomyEntries(
    serializedRelatedDest,
    locale,
    [
      'name',
      'country',
      'description',
      'longDescription',
      'highlights',
      'thingsToDo',
      'metaTitle',
      'metaDescription',
    ]
  ).map((dest: Record<string, unknown>) => {
    const localized = localizeEntityFields(dest, locale, [
        'name',
        'country',
        'description',
      ]);
    return {
      _id: localized._id == null ? undefined : String(localized._id),
      name: localized.name,
      slug: localized.slug,
      image: localized.image,
      description: localized.description,
      featured: localized.featured,
      urlType: localized.urlType,
      parentPage: localized.parentPage,
      tourCount:
        relatedDestinationCountBySlug.get(String(dest.slug || '')) ||
        Number(dest.tourCount) ||
        0,
    };
  });

  return {
    destination: localizedDestination as unknown as Destination,
    destinationTours: localizedTours as unknown as Tour[],
    allCategories: localizedCategories as unknown as Category[],
    reviews: serializedReviews,
    relatedDestinations: localizedRelatedDestinations as unknown as Destination[],
    contentLocales: explicitContentLocales(destinationCandidate, ['name', 'description']),
  };
}

function getPageData(slug: string, locale: string) {
  return unstable_cache(
    () => loadDestinationPageData(slug, locale),
    ['destination-page-data', slug, locale],
    {
      revalidate: 1800,
      tags: ['destination-pages', `destination-page:${slug}`],
    },
  )();
}

export async function renderDestinationDetail(slug: string, locale: string): Promise<React.ReactElement | null> {
  const { destination, destinationTours, allCategories, reviews, relatedDestinations } = await getPageData(slug, locale);

  if (!destination) return null;

  const destinationPath = contentPath(
    'destination',
    slug,
    destination.urlType,
    null,
    destination.parentPage?.slug,
  );
  const schemaBreadcrumbs = buildContentBreadcrumbs({
    currentTitle: String(destination.name || ''),
    breadcrumbLabel: destination.breadcrumbLabel,
    parentPage: destination.parentPage,
    rootLabel: 'Destinations',
    rootHref: '/destinations',
  }).map((crumb) => ({ name: crumb.label, url: crumb.href || destinationPath }));
  const contextualLinks = destinationTours.flatMap((tour) => {
    const categories = Array.isArray(tour.category) ? tour.category : [tour.category];
    return categories.flatMap((category) => {
      if (!category || typeof category !== 'object') return [];
      const record = category as unknown as {
        name?: string;
        slug?: string;
        urlType?: string;
        parentPage?: { slug?: string } | null;
      };
      if (!record.name || !record.slug) return [];
      return [{
        label: record.name,
        href: localizedContentPath(
          'category',
          record.slug,
          record.urlType,
          locale,
          null,
          record.parentPage?.slug,
        ),
      }];
    });
  });

  return (
    <>
      <DestinationSchema
        locale={locale}
        name={destination.name as string}
        slug={slug}
        description={destination.description as string}
        image={destination.image as string}
        country={destination.country as string}
        urlType={destination.urlType}
        parentPage={destination.parentPage}
        breadcrumbs={schemaBreadcrumbs}
        tours={destinationTours.map((tour) => ({
          title: tour.title,
          slug: tour.slug,
          urlType: tour.urlType,
          destination: tour.destination,
          parentPage: tour.parentPage,
          image: tour.image,
        }))}
      />
      <DestinationPageClient
        destination={destination}
        destinationTours={destinationTours}
        allCategories={allCategories}
        reviews={reviews}
        relatedDestinations={relatedDestinations}
        contextualLinks={contextualLinks}
      />
    </>
  );
}
