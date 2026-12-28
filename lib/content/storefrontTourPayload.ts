import { cardPriceOptions, OPTION_PRICE_FIELDS } from '@/lib/pricing/effectivePrice';
type UnknownRecord = Record<string, unknown>;

const asRecord = (value: unknown): UnknownRecord | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : null;

const compactTaxonomyRef = (value: unknown): unknown => {
  const record = asRecord(value);
  if (!record) return value;

  return {
    _id: record._id == null ? undefined : String(record._id),
    name: record.name,
    slug: record.slug,
    icon: record.icon,
    urlType: record.urlType,
    parentPage: record.parentPage,
  };
};

/**
 * Keep only the fields rendered by a destination tour card or required by the
 * booking sidebar. Full catalogue records contain translations, itineraries,
 * FAQs and galleries that can multiply a destination response by megabytes.
 */
export function toDestinationTourPayload(tour: UnknownRecord): UnknownRecord {
  return {
    _id: tour._id == null ? undefined : String(tour._id),
    id: tour.id,
    title: tour.title,
    description: tour.description,
    slug: tour.slug,
    urlType: tour.urlType,
    parentPage: tour.parentPage,
    image: tour.image,
    pricingSummary: tour.pricingSummary,
    price: tour.price,
    discountPrice: tour.discountPrice,
    originalPrice: tour.originalPrice,
    discountPercent: tour.discountPercent,
    duration: tour.duration,
    rating: tour.rating,
    reviewCount: tour.reviewCount,
    reviews: tour.reviews,
    bookings: tour.bookings,
    isFeatured: tour.isFeatured,
    specialOffer: tour.specialOffer,
    fullyBooked: tour.fullyBooked,
    spotsLeft: tour.spotsLeft,
    location: tour.location,
    destination: compactTaxonomyRef(tour.destination),
    category: Array.isArray(tour.category)
      ? tour.category.map(compactTaxonomyRef)
      : compactTaxonomyRef(tour.category),
    availability: tour.availability,
    bookingOptions: tour.bookingOptions,
    addOns: tour.addOns,
    groupSize: tour.groupSize,
    maxGroupSize: tour.maxGroupSize,
    languages: tour.languages,
    instantConfirmation: tour.instantConfirmation,
    meetingPoint: tour.meetingPoint,
    operatedBy: tour.operatedBy,
    revenueGuestPrices: tour.revenueGuestPrices,
    tieredRefunds: tour.tieredRefunds,
    tags: tour.tags,
    includes: tour.includes,
    highlights: tour.highlights,
    whatsIncluded: tour.whatsIncluded,
    whatsNotIncluded: tour.whatsNotIncluded,
  };
}

/**
 * The words of one language, and nothing of the other four: they were four fifths of what a
 * list page fetched (5.8 MB for all trips). `en` is what the localization helpers fall back to,
 * and the German title is how they tell two records of one address apart.
 */
export const spokenFields = (locale: string, fields: readonly string[]) => Array.from(new Set([
  ...[locale, 'en'].flatMap((language) => fields.map((field) => `translations.${language}.${field}`)),
  'translations.de.title',
])).join(' ');

const TOUR_WORDS = [
  'title', 'description', 'location', 'duration', 'includes', 'highlights',
  'whatsIncluded', 'whatsNotIncluded', 'tags', 'metaTitle', 'metaDescription',
] as const;

/** A projection with `translations` narrowed to the words a trip card shows in this language. */
export const spokenTourSelect = (select: string, locale: string, alsoTranslated: readonly string[] = []) =>
  select.replace(/\btranslations\b/, spokenFields(locale, [...TOUR_WORDS, ...alsoTranslated]));

/**
 * Database projection for category (catalogue) page tours. It holds every
 * field the page renders, the booking sidebar reads, and the localization
 * helpers score or translate (`translations`, narrowed by `spokenTourSelect`, `tenantId`,
 * `isPublished`), so locale selection picks exactly the record it did before.
 * Itineraries, FAQs, galleries and policy text stay in the database.
 */
export const CATEGORY_TOUR_SELECT = [
  'title', 'description', 'slug', 'urlType', 'parentPage',
  'image', 'pricingSummary', 'price', 'discountPrice', 'originalPrice',
  'discountPercent', 'duration', 'rating', 'reviewCount', 'reviews', 'bookings',
  'isFeatured', 'isPublished', 'specialOffer', 'fullyBooked', 'spotsLeft',
  'location', 'destination', 'category', 'availability', 'bookingOptions',
  'addOns', 'groupSize', 'maxGroupSize', 'languages', 'instantConfirmation',
  'meetingPoint', 'operatedBy', 'revenueGuestPrices', 'tieredRefunds',
  'bookingCutoffMinutes', 'pricingKey', 'tags', 'includes', 'highlights',
  'whatsIncluded', 'whatsNotIncluded', 'metaTitle', 'metaDescription',
  'translations', 'tenantId',
].join(' ');

/** Populated destination fields a category page needs (cards, popular destinations, links). */
export const categoryTourDestinationSelect = (locale: string) =>
  `name slug image urlType parentPage country description ${spokenFields(locale, ['name', 'description', 'country'])}`;

/** Populated category fields kept on each category-page tour. */
export const categoryTourCategorySelect = (locale: string) =>
  `name slug icon urlType parentPage ${spokenFields(locale, ['name'])}`;

const categoryPageDestinationRef = (value: unknown): unknown => {
  const record = asRecord(value);
  if (!record) return value;

  return {
    _id: record._id == null ? undefined : String(record._id),
    name: record.name,
    slug: record.slug,
    image: record.image,
    urlType: record.urlType,
    parentPage: record.parentPage,
  };
};

/**
 * Category pages render a tour card per trip and open the booking sidebar on
 * the same record. Send exactly that contract in the visitor's language: no
 * `translations` map, no itinerary/FAQ/gallery, and compact destination and
 * category references instead of the full populated documents.
 */
export function toCategoryTourPayload(tour: UnknownRecord): UnknownRecord {
  return {
    ...toDestinationTourPayload(tour),
    destination: categoryPageDestinationRef(tour.destination),
    category: Array.isArray(tour.category)
      ? tour.category.map(compactTaxonomyRef)
      : compactTaxonomyRef(tour.category),
    bookingCutoffMinutes: tour.bookingCutoffMinutes,
    pricingKey: tour.pricingKey,
  };
}

/** What only the booking panel reads: the list pages do not fetch it (see tripPanel.ts). */
const PANEL_ONLY = new Set([
  'category', 'availability', 'bookingOptions', 'addOns', 'groupSize', 'instantConfirmation', 'meetingPoint',
  'operatedBy', 'revenueGuestPrices', 'tieredRefunds', 'bookingCutoffMinutes', 'pricingKey',
]);

/**
 * Database projection for the cards of a category page. The words stay complete: the choice
 * between two records of one address reads them, also the ones no card shows.
 */
export const CATEGORY_CARD_SELECT = [
  ...CATEGORY_TOUR_SELECT.split(' ').filter((field) => !PANEL_ONLY.has(field)), ...OPTION_PRICE_FIELDS,
].join(' ');

/** The three numbers of the price summary that customerFromPrice reads. */
const cardPriceSummary = (value: unknown) => {
  const summary = asRecord(value);
  return summary ? { fromPrice: summary.fromPrice, version: summary.version, validThrough: summary.validThrough } : value;
};

/** What a trip card on any list page draws, searches, sorts, links and prices with. */
function cardFields(tour: UnknownRecord): UnknownRecord {
  return {
    _id: tour._id == null ? undefined : String(tour._id),
    title: tour.title,
    description: tour.description,
    slug: tour.slug,
    urlType: tour.urlType,
    parentPage: tour.parentPage,
    image: tour.image,
    pricingSummary: cardPriceSummary(tour.pricingSummary),
    price: tour.price,
    discountPrice: tour.discountPrice,
    originalPrice: tour.originalPrice,
    discountPercent: tour.discountPercent,
    bookingOptions: cardPriceOptions(tour.bookingOptions),
    duration: tour.duration,
    rating: tour.rating,
    reviewCount: tour.reviewCount,
    reviews: tour.reviews,
    bookings: tour.bookings,
    highlights: tour.highlights,
  };
}

/** A card of a category page. The booking panel fetches its own record when a guest opens it. */
export const toCategoryCardPayload = (tour: UnknownRecord): UnknownRecord => ({
  ...cardFields(tour),
  destination: categoryPageDestinationRef(tour.destination),
});

/** The page lists the first few different highlights of its trips: the trips after those need not carry any. */
export function withFirstHighlights<T extends UnknownRecord>(tours: T[], count = 6): T[] {
  const seen = new Set<string>();
  return tours.map((tour) => {
    if (seen.size >= count) return { ...tour, highlights: undefined };
    for (const highlight of Array.isArray(tour.highlights) ? tour.highlights : []) {
      if (typeof highlight === 'string' && highlight.trim()) seen.add(highlight.trim());
    }
    return tour;
  });
}

/**
 * One object per place (or kind) instead of an equal copy on every trip: what a page sends to the
 * browser writes a shared object once. Call it last; storing the list anywhere makes copies again.
 */
export function withSharedPlaces<T extends UnknownRecord>(tours: T[]): T[] {
  const known = new Map<string, unknown>();
  const shared = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(shared);
    if (!asRecord(value)) return value;
    const key = JSON.stringify(value);
    if (!known.has(key)) known.set(key, value);
    return known.get(key);
  };
  return tours.map((tour) => ({
    ...tour,
    ...(tour.destination ? { destination: shared(tour.destination) } : {}),
    ...(tour.category ? { category: shared(tour.category) } : {}),
    ...(tour.categories ? { categories: shared(tour.categories) } : {}),
  }));
}

/**
 * Database projection for the trips of an attraction or catalogue page: the category page's
 * cards and what these add, with the words of the page's own language only.
 */
export const attractionTourSelect = (locale: string) =>
  `${spokenTourSelect(CATEGORY_CARD_SELECT, locale, ['difficulty'])} category difficulty createdAt`;

/** What those cards draw, search and sort by. Whole records made one page 2.7 MB in five languages. */
export function toAttractionTourPayload(tour: UnknownRecord): UnknownRecord {
  const named = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(named);
    const record = asRecord(value);
    return record ? { _id: record._id, name: record.name, slug: record.slug } : value;
  };
  return {
    ...cardFields(tour),
    destination: named(tour.destination),
    category: named(tour.category),
    isFeatured: tour.isFeatured,
    specialOffer: tour.specialOffer,
    tags: tour.tags,
    languages: tour.languages,
    maxGroupSize: tour.maxGroupSize,
    difficulty: tour.difficulty,
    createdAt: tour.createdAt,
  };
}

/** Compact card/search payload for the all-tours client grid. */
export function toToursIndexPayload(tour: UnknownRecord): UnknownRecord {
  const destination = compactTaxonomyRef(tour.destination);
  const categories = Array.isArray(tour.categories)
    ? tour.categories.map(compactTaxonomyRef)
    : tour.category
      ? [compactTaxonomyRef(tour.category)]
      : [];

  return {
    _id: tour._id == null ? undefined : String(tour._id),
    title: tour.title,
    description: tour.description,
    slug: tour.slug,
    urlType: tour.urlType,
    parentPage: tour.parentPage,
    image: tour.image,
    pricingSummary: cardPriceSummary(tour.pricingSummary),
    discountPrice: tour.discountPrice,
    originalPrice: tour.originalPrice,
    discountPercent: tour.discountPercent,
    // The option prices the card needs to show the trip page figure.
    bookingOptions: cardPriceOptions(tour.bookingOptions),
    rating: tour.rating,
    reviewCount: tour.reviewCount,
    duration: tour.duration,
    isFeatured: tour.isFeatured,
    createdAt: tour.createdAt,
    destination,
    categories,
  };
}

/**
 * Drop the every-language `translations` map from a record that has already
 * been localized for the visitor, before it is handed to a client component.
 */
export function withoutTranslations<T extends UnknownRecord>(entry: T): Omit<T, 'translations'> {
  const { translations: _translations, ...rest } = entry;
  void _translations;
  return rest;
}
