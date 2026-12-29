// Shared content resolution for attraction/landing pages ("Pages" in the
// admin). Used by the public page route and the public API so both agree on
// which tours and linked pages a page shows.

import { Types } from 'mongoose';
import dbConnect from '@/lib/dbConnect';
import AttractionPage from '@/lib/models/AttractionPage';
import Tour from '@/lib/models/Tour';
import Category from '@/lib/models/Category';
import Destination from '@/lib/models/Destination';
import { attractionTourSelect, spokenFields, toAttractionTourPayload, withSharedPlaces } from '@/lib/content/storefrontTourPayload';
import { escapeRegex } from '@/lib/utils/escapeRegex';
import { attractionPagePath, contentPath } from '@/lib/content/contentUrl';
import { localizeEntityFields } from '@/lib/i18n/contentLocalization';
import { localizeTour } from '@/lib/i18n/localizeTour';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { PUBLIC_CONTENT_FILTER, publicKinds, publicPlace } from '@/lib/content/publicContentFilter';
import { isPublicRecord, joinMany, joinOne, readCardNames, readCitySlugs } from '@/lib/content/taxonomyRead';

export const ATTRACTION_PAGE_LOCALIZED_FIELDS = [
  'title',
  'description',
  'longDescription',
  'gridTitle',
  'gridSubtitle',
  'linkedPagesTitle',
  'linkedPagesSubtitle',
  'highlights',
  'features',
  'metaTitle',
  'metaDescription',
];

type LeanRecord = Record<string, unknown>;

/** For the public API; the pages join the names themselves (joinCardNames). */
const apiReferences = [
  { ...publicPlace('name slug country image description'), model: Destination },
  { ...publicKinds('name slug'), model: Category },
];

/**
 * What `populate(publicPlace, publicKinds)` gives, from the lists read beside the trips: a
 * populate is one more wait for a database that is 0.12 s away. A withdrawn place is no place.
 */
function joinCardNames<T extends LeanRecord>(tours: T[], names: Awaited<ReturnType<typeof readCardNames>>): T[] {
  return tours.map((tour) => ({
    ...tour,
    destination: joinOne(names.destinations, tour.destination, isPublicRecord),
    category: Array.isArray(tour.category)
      ? joinMany(names.categories, tour.category, isPublicRecord)
      : joinOne(names.categories, tour.category, isPublicRecord),
  }));
}

/**
 * Trip cards on attraction and catalogue pages in the visitor's language
 * (title, description, duration... from each trip's own translations, English
 * where a field has none). The category page already did this; these two
 * templates printed every trip in English on Arabic pages.
 */
export function localizeAttractionTours<T extends LeanRecord>(tours: T[], locale: string): T[] {
  const named = (value: unknown): unknown => (Array.isArray(value)
    ? value.map(named)
    : value && typeof value === 'object' ? localizeEntityFields(value as LeanRecord, locale, ['name']) : value);
  return tours.map((tour) => {
    const localized = localizeTour(tour as Parameters<typeof localizeTour>[0], locale) as unknown as T;
    return { ...localized, destination: named(localized.destination), category: named(localized.category) };
  });
}

/** The trips of a page as its cards need them, in the page's language. */
export async function resolveAttractionPageCards(page: PageLike, locale: string) {
  const { tours, totalTours } = await resolveAttractionPageTours(page, attractionTourSelect(locale), locale);
  return {
    tours: withSharedPlaces(JSON.parse(JSON.stringify(localizeAttractionTours(tours, locale).map(toAttractionTourPayload))) as LeanRecord[]),
    totalTours,
  };
}

const TOUR_SORT = { isFeatured: -1 as const, rating: -1 as const, bookings: -1 as const };

interface PageLike {
  _id: Types.ObjectId | string;
  pageType?: string;
  categoryId?: unknown;
  title?: string;
  keywords?: string[];
  highlights?: string[];
  linkedTourIds?: Array<Types.ObjectId | string>;
}

/**
 * Tours a page displays, in priority order:
 * 1. Admin-curated tours (linkedTourIds) — exact list, admin order.
 * 2. Tours referencing the page (attractions/interests) or its linked category.
 * 3. Keyword/title fallback, then featured tours, so the page never renders empty.
 *
 * `fields` keeps the read to what the caller sends on; empty reads whole records.
 */
export async function resolveAttractionPageTours(page: PageLike, fields = '', locale?: string) {
  await dbConnect();
  const names = locale ? readCardNames(locale) : null;
  names?.catch(() => undefined); // awaited below, with the trips
  type Read = { select: (fields: string) => Read; populate: (references: unknown) => Read; lean: () => Promise<unknown> };
  const cards = async (query: unknown): Promise<LeanRecord[]> => {
    const read = (query as Read).select(fields);
    if (!names) return await read.populate(apiReferences).lean() as LeanRecord[];
    const [tours, known] = await Promise.all([read.lean() as Promise<LeanRecord[]>, names]);
    return joinCardNames(tours, known);
  };

  const curatedIds = (page.linkedTourIds || []).filter((id) => Types.ObjectId.isValid(String(id)));
  if (curatedIds.length > 0) {
    const curated = await cards(Tour.find({
      _id: { $in: curatedIds },
      isPublished: true,
      ...DEFAULT_TENANT_FILTER,
    }));
    const order = new Map(curatedIds.map((id, index) => [String(id), index]));
    curated.sort((a, b) => (order.get(String(a._id)) ?? 0) - (order.get(String(b._id)) ?? 0));
    return { tours: curated, totalTours: curated.length };
  }

  if (page.pageType === 'category' && page.categoryId) {
    const categoryId =
      typeof page.categoryId === 'object' && page.categoryId !== null && '_id' in (page.categoryId as LeanRecord)
        ? (page.categoryId as LeanRecord)._id
        : page.categoryId;
    // Either the stored category id or the populated category's own id.
    const categoryRef = categoryId as Types.ObjectId | string;
    const filter = {
      $and: [
        { isPublished: true },
        DEFAULT_TENANT_FILTER,
        { $or: [{ interests: page._id }, { category: categoryRef }] },
      ],
    };
    const [tours, totalTours] = await Promise.all([
      cards(Tour.find(filter).sort(TOUR_SORT).limit(60)),
      Tour.countDocuments(filter),
    ]);
    return { tours, totalTours };
  }

  // Attraction pages: tours that reference this page directly.
  const directFilter = {
    attractions: page._id,
    isPublished: true,
    ...DEFAULT_TENANT_FILTER,
  };
  // Keyword fallback.
  const searchQueries: LeanRecord[] = [];
  if (page.title) {
    const titlePattern = new RegExp(escapeRegex(page.title), 'i');
    searchQueries.push({ title: { $regex: titlePattern } }, { description: { $regex: titlePattern } });
  }
  if (page.keywords?.length) {
    searchQueries.push({ tags: { $in: page.keywords } });
    for (const keyword of page.keywords) {
      const pattern = new RegExp(escapeRegex(keyword), 'i');
      searchQueries.push({ title: { $regex: pattern } });
    }
  }
  // Asked for together: more than half of these pages have no trip of their own, and one
  // question after the other made them wait for the database three times.
  const directCards = cards(Tour.find(directFilter).sort(TOUR_SORT).limit(60));
  const matchedCards = searchQueries.length > 0
    ? cards(Tour.find({
      $and: [{ isPublished: true }, DEFAULT_TENANT_FILTER, { $or: searchQueries }],
    })
      .sort(TOUR_SORT)
      .limit(50))
    : Promise.resolve([]);
  // Featured fallback so the page never renders empty.
  const featuredCards = cards(Tour.find({
    isPublished: true,
    isFeatured: true,
    ...DEFAULT_TENANT_FILTER,
  })
    .sort({ rating: -1, bookings: -1 })
    .limit(20));
  // Each is awaited only when the one before it is empty; a failure then still counts.
  matchedCards.catch(() => undefined);
  featuredCards.catch(() => undefined);

  const direct = await directCards;
  if (direct.length > 0) {
    // Fewer than the limit is all there are: no need to go back and count.
    const totalTours = direct.length < 60 ? direct.length : await Tour.countDocuments(directFilter);
    return { tours: direct, totalTours };
  }
  const matched = await matchedCards;
  if (matched.length > 0) return { tours: matched, totalTours: matched.length };
  const featured = await featuredCards;
  return { tours: featured, totalTours: featured.length };
}

export interface LinkedPageCard {
  id: string;
  title: string;
  description?: string;
  image?: string;
  href: string;
  kind: 'page' | 'category';
}

/**
 * Cards for other pages an admin embedded in this page — attraction pages
 * (linkedPageIds) and categories (linkedCategoryIds). Unpublished targets are
 * skipped so a draft never leaks onto the storefront.
 */
export async function resolveLinkedPageCards(page: {
  linkedPageIds?: Array<Types.ObjectId | string>;
  linkedCategoryIds?: Array<Types.ObjectId | string>;
}, locale: string): Promise<LinkedPageCard[]> {
  await dbConnect();

  const pageIds = (page.linkedPageIds || []).filter((id) => Types.ObjectId.isValid(String(id)));
  const categoryIds = (page.linkedCategoryIds || []).filter((id) => Types.ObjectId.isValid(String(id)));
  if (pageIds.length === 0 && categoryIds.length === 0) return [];

  const [cities, pages, categories] = await Promise.all([
    readCitySlugs(),
    pageIds.length
      ? AttractionPage.find({
          ...DEFAULT_TENANT_FILTER,
          ...PUBLIC_CONTENT_FILTER,
          _id: { $in: pageIds },
        })
          .select(`title slug description heroImage pageType urlType cityDestination parentPage ${spokenFields(locale, ['title', 'description'])}`)
          .lean()
      : [],
    categoryIds.length
      ? Category.find({
          ...DEFAULT_TENANT_FILTER,
          ...PUBLIC_CONTENT_FILTER,
          _id: { $in: categoryIds },
        })
          .select(`name slug description heroImage urlType cityDestination parentPage ${spokenFields(locale, ['name', 'description'])}`)
          .lean()
      : [],
  ]);

  const cards: LinkedPageCard[] = [];

  for (const doc of pages as LeanRecord[]) {
    const localized = localizeEntityFields(doc, locale, ['title', 'description']);
    cards.push({
      id: String(doc._id),
      title: String(localized.title || ''),
      description: localized.description ? String(localized.description) : undefined,
      image: doc.heroImage ? String(doc.heroImage) : undefined,
      href: attractionPagePath(
        String(doc.slug),
        doc.pageType as string | undefined,
        doc.urlType as string | undefined,
        joinOne(cities, doc.cityDestination)?.slug,
        (doc.parentPage as { slug?: string } | undefined)?.slug,
      ),
      kind: 'page',
    });
  }

  for (const doc of categories as LeanRecord[]) {
    const localized = localizeEntityFields(doc, locale, ['name', 'description']);
    cards.push({
      id: String(doc._id),
      title: String(localized.name || ''),
      description: localized.description ? String(localized.description) : undefined,
      image: doc.heroImage ? String(doc.heroImage) : undefined,
      href: contentPath(
        'category',
        String(doc.slug),
        doc.urlType as string | undefined,
        joinOne(cities, doc.cityDestination)?.slug,
        (doc.parentPage as { slug?: string } | undefined)?.slug,
      ),
      kind: 'category',
    });
  }

  // Preserve the admin's selection order: pages first as picked, then categories.
  const orderMap = new Map<string, number>();
  [...pageIds, ...categoryIds].forEach((id, index) => orderMap.set(String(id), index));
  cards.sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0));

  return cards;
}
