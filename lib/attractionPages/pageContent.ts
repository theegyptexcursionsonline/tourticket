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

/** For the cards of a page with the names in its language; without one as the public API gives them. */
const cardReferences = (locale?: string) => (locale
  ? [
    { ...publicPlace(`name slug ${spokenFields(locale, ['name'])}`), model: Destination },
    { ...publicKinds(`name slug ${spokenFields(locale, ['name'])}`), model: Category },
  ]
  : [
    { ...publicPlace('name slug country image description'), model: Destination },
    { ...publicKinds('name slug'), model: Category },
  ]);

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
  const references = cardReferences(locale);
  await dbConnect();

  const curatedIds = (page.linkedTourIds || []).filter((id) => Types.ObjectId.isValid(String(id)));
  if (curatedIds.length > 0) {
    const curated = await Tour.find({
      _id: { $in: curatedIds },
      isPublished: true,
      ...DEFAULT_TENANT_FILTER,
    })
      .select(fields).populate(references)
      .lean();
    const order = new Map(curatedIds.map((id, index) => [String(id), index]));
    curated.sort((a, b) => (order.get(String(a._id)) ?? 0) - (order.get(String(b._id)) ?? 0));
    return { tours: curated as unknown as LeanRecord[], totalTours: curated.length };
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
      Tour.find(filter).select(fields).populate(references).sort(TOUR_SORT).limit(60).lean(),
      Tour.countDocuments(filter),
    ]);
    return { tours: tours as unknown as LeanRecord[], totalTours };
  }

  // Attraction pages: tours that reference this page directly.
  const directFilter = {
    attractions: page._id,
    isPublished: true,
    ...DEFAULT_TENANT_FILTER,
  };
  const direct = await Tour.find(directFilter)
    .select(fields).populate(references)
    .sort(TOUR_SORT)
    .limit(60)
    .lean();
  if (direct.length > 0) {
    const totalTours = await Tour.countDocuments(directFilter);
    return { tours: direct as unknown as LeanRecord[], totalTours };
  }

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
  if (searchQueries.length > 0) {
    const matched = await Tour.find({
      $and: [{ isPublished: true }, DEFAULT_TENANT_FILTER, { $or: searchQueries }],
    })
      .select(fields).populate(references)
      .sort(TOUR_SORT)
      .limit(50)
      .lean();
    if (matched.length > 0) {
      return { tours: matched as unknown as LeanRecord[], totalTours: matched.length };
    }
  }

  // Featured fallback so the page never renders empty.
  const featured = await Tour.find({
    isPublished: true,
    isFeatured: true,
    ...DEFAULT_TENANT_FILTER,
  })
    .select(fields).populate(references)
    .sort({ rating: -1, bookings: -1 })
    .limit(20)
    .lean();
  return { tours: featured as unknown as LeanRecord[], totalTours: featured.length };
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

  const [pages, categories] = await Promise.all([
    pageIds.length
      ? AttractionPage.find({
          ...DEFAULT_TENANT_FILTER,
          ...PUBLIC_CONTENT_FILTER,
          _id: { $in: pageIds },
        })
          .select(`title slug description heroImage pageType urlType cityDestination parentPage ${spokenFields(locale, ['title', 'description'])}`)
          .populate('cityDestination', 'slug')
          .lean()
      : [],
    categoryIds.length
      ? Category.find({
          ...DEFAULT_TENANT_FILTER,
          ...PUBLIC_CONTENT_FILTER,
          _id: { $in: categoryIds },
        })
          .select(`name slug description heroImage urlType cityDestination parentPage ${spokenFields(locale, ['name', 'description'])}`)
          .populate('cityDestination', 'slug')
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
        (doc.cityDestination as { slug?: string } | undefined)?.slug,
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
        (doc.cityDestination as { slug?: string } | undefined)?.slug,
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
