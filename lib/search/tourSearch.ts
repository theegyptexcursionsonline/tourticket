import type { PipelineStage, QueryFilter } from 'mongoose';
import Fuse from 'fuse.js';
import Tour, { type ITour } from '@/lib/models/Tour';
import Category from '@/lib/models/Category';
import Destination from '@/lib/models/Destination';
import { publicKinds, publicPlace } from '@/lib/content/publicContentFilter';
import { localizeEntityFields } from '@/lib/i18n/contentLocalization';
import { defaultLocale, locales } from '@/i18n/config';
import { escapeRegex } from '@/lib/utils/escapeRegex';

export const SEARCH_PAGE_SIZE = 24;
// A caller that asks for no page gets one answer of this size, as before.
export const SEARCH_LIST_LIMIT = 100;
export const SEARCH_MAX_LIMIT = 480;

// What a result card shows, plus what its price needs (listingFromPrice). Whole
// tour records, every translation included, made each answer 0.3-1.4 MB and were
// most of the wait; staff fields on them were never meant to be public.
const CARD_FIELDS = [
  'title', 'slug', 'urlType', 'parentPage', 'image', 'location', 'duration', 'tags', 'featured',
  'rating', 'reviewCount', 'bookings', 'price', 'discountPrice', 'originalPrice', 'discountPercent',
  'pricingSummary', 'bookingOptions.price', 'bookingOptions.type', 'bookingOptions.applyTourDiscount',
  'bookingOptions.timeSlots.price', 'category', 'destination',
];
const LOCALIZED_FIELDS = ['title', 'duration', 'location'];

type Sort = Record<string, 1 | -1 | { $meta: 'textScore' }>;

/** A supported site language, or the default for anything else. */
export function searchLocale(value: string | null | undefined): string {
  return value && (locales as readonly string[]).includes(value) ? value : defaultLocale;
}

function wholeNumber(value: string | null, fallback: number, maximum: number): number {
  if (value === null || !/^\d{1,6}$/.test(value)) return fallback;
  return Math.min(Math.max(Number(value), 1), maximum);
}

export function searchPaging(params: URLSearchParams) {
  const paged = params.has('page') || params.has('limit');
  return {
    paged,
    page: wholeNumber(params.get('page'), 1, 100_000),
    limit: wholeNumber(params.get('limit'), paged ? SEARCH_PAGE_SIZE : SEARCH_LIST_LIMIT, SEARCH_MAX_LIMIT),
  };
}

// Arabic is typed with and without hamza, and with or without the article, and
// European words with or without their accents: "الاهرامات" must find "أهرامات",
// "croisiere" must find "croisière".
const SAME_LETTERS = ['اأإآ', 'ةه', 'يىئ', 'وؤ', 'aàâäá', 'eéèêë', 'iíîï', 'oóôö', 'uúùûü', 'cç', 'nñ'];

export function searchWordPattern(word: string): string {
  const bare = /^ال.{2,}/.test(word) ? word.slice(2) : word;
  return Array.from(bare)
    .map((letter) => {
      const group = SAME_LETTERS.find((letters) => letters.includes(letter));
      return group ? `[${group}]` : escapeRegex(letter);
    })
    .join('');
}

/** The words of a search, bounded so a pasted text cannot become a huge query. */
export function searchWords(query: string): string[] {
  const words = query.slice(0, 120).toLowerCase().split(/\s+/).filter((word) => word.length > 1);
  return [...new Set(words)].slice(0, 8);
}

// The price a card shows, for sorting in the database; null when a tour has none.
const SHOWN_PRICE = {
  $cond: [
    { $gt: ['$pricingSummary.fromPrice', 0] }, '$pricingSummary.fromPrice',
    { $cond: [{ $gt: ['$discountPrice', 0] }, '$discountPrice', null] },
  ],
};
// Only a score real reviews back may order the list.
const PROVEN_RATING = { $cond: [{ $gte: [{ $ifNull: ['$reviewCount', 0] }, 1] }, { $ifNull: ['$rating', 0] }, 0] };

function chosenSort(sortBy: string | null): Sort | null {
  // Tours with no price go last in both directions.
  if (sortBy === 'price-asc') return { _unpriced: 1, _price: 1, _id: 1 };
  if (sortBy === 'price-desc') return { _unpriced: 1, _price: -1, _id: 1 };
  if (sortBy === 'rating') return { _rating: -1, bookings: -1, _id: 1 };
  return null;
}

async function readPage(options: {
  match: QueryFilter<ITour>;
  relevance: Sort;
  sortBy: string | null;
  locale: string;
  skip: number;
  limit: number;
  /** Extra computed fields the relevance order needs. */
  computed?: Record<string, unknown>;
}) {
  const { match, relevance, sortBy, locale, skip, limit, computed = {} } = options;
  const fields = [
    ...CARD_FIELDS,
    ...(locale === defaultLocale ? [] : LOCALIZED_FIELDS.map((field) => `translations.${locale}.${field}`)),
  ];
  const pipeline = [
    { $match: match },
    { $addFields: { _price: SHOWN_PRICE, _rating: PROVEN_RATING, ...computed } },
    { $addFields: { _unpriced: { $cond: [{ $eq: ['$_price', null] }, 1, 0] } } },
    // `_id` settles ties, so no tour is repeated or skipped between pages.
    { $sort: chosenSort(sortBy) ?? relevance },
    { $skip: skip },
    { $limit: limit },
    { $project: Object.fromEntries(fields.map((field) => [field, 1])) },
  ] as PipelineStage[];
  const rows = await Tour.aggregate(pipeline);
  await Tour.populate(rows, [
    { ...publicKinds('name'), model: Category },
    { ...publicPlace('name slug'), model: Destination },
  ]);
  return rows.map((row: Record<string, unknown>) => {
    if (locale === defaultLocale) return row;
    const { translations: _wording, ...card } = localizeEntityFields(row, locale, LOCALIZED_FIELDS, locale);
    return card;
  });
}

export interface TourSearchOptions {
  query: string;
  filters: QueryFilter<ITour>;
  sortBy: string | null;
  locale: string;
  page: number;
  limit: number;
}

/**
 * One page of the tour search. The way of matching is chosen by what finds
 * anything at all (full-text, then any word in English or in the visitor's
 * language, then a fuzzy match), never by what one page holds, so every page
 * of one search comes from the same list and the last match can be reached.
 */
export async function searchTourCards({ query, filters, sortBy, locale, page, limit }: TourSearchOptions) {
  const text = query.trim();
  const paging = { sortBy, locale, skip: (page - 1) * limit, limit };

  if (!text) {
    const [tours, total] = await Promise.all([
      readPage({ ...paging, match: filters, relevance: { featured: -1, bookings: -1, _rating: -1, _id: 1 } }),
      Tour.countDocuments(filters),
    ]);
    return { tours, total };
  }

  const textMatch = { ...filters, $text: { $search: text.slice(0, 120) } } as QueryFilter<ITour>;
  const textTotal = await Tour.countDocuments(textMatch);
  if (textTotal > 0) {
    const score = { $meta: 'textScore' as const };
    return {
      tours: await readPage({ ...paging, match: textMatch, computed: { _score: score }, relevance: { _score: -1, _rating: -1, _id: 1 } }),
      total: textTotal,
    };
  }

  const patterns = searchWords(text).map(searchWordPattern).filter(Boolean);
  if (patterns.length > 0) {
    const places = ['title', 'description', 'location', 'tags'];
    const paths = [...places, ...(locale === defaultLocale ? [] : places.map((field) => `translations.${locale}.${field}`))];
    const wordMatch = {
      $and: [
        filters,
        { $or: patterns.flatMap((pattern) => paths.map((path) => ({ [path]: { $regex: pattern, $options: 'i' } }))) },
      ],
    } as unknown as QueryFilter<ITour>;
    const wordTotal = await Tour.countDocuments(wordMatch);
    if (wordTotal > 0) {
      // Tours naming more of the words in their title come first.
      const titles = ['$title', ...(locale === defaultLocale ? [] : [`$translations.${locale}.title`])];
      const inTitle = { $sum: patterns.map((regex) => ({
        $cond: [{ $or: titles.map((title) => ({ $regexMatch: { input: { $ifNull: [title, ''] }, regex, options: 'i' } })) }, 1, 0],
      })) };
      return {
        tours: await readPage({ ...paging, match: wordMatch, computed: { _score: inTitle }, relevance: { _score: -1, _rating: -1, bookings: -1, _id: 1 } }),
        total: wordTotal,
      };
    }
  }

  // Last resort for misspellings. The closest twenty, as before: beyond that a
  // fuzzy match is noise.
  const catalogue = await Tour.find(filters).select('title location tags description').lean();
  const close = new Fuse(catalogue, {
    keys: [
      { name: 'title', weight: 0.4 },
      { name: 'location', weight: 0.3 },
      { name: 'tags', weight: 0.2 },
      { name: 'description', weight: 0.1 },
    ],
    threshold: 0.4,
    minMatchCharLength: 2,
    ignoreLocation: true,
  }).search(text.slice(0, 32)).slice(0, 20).map(({ item }) => item._id);
  if (close.length === 0) return { tours: [], total: 0 };
  return {
    tours: await readPage({
      ...paging,
      match: { _id: { $in: close } } as QueryFilter<ITour>,
      computed: { _score: { $indexOfArray: [close, '$_id'] } },
      relevance: { _score: 1, _id: 1 },
    }),
    total: close.length,
  };
}
