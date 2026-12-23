import AttractionPage from '@/lib/models/AttractionPage';
import Category from '@/lib/models/Category';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { PUBLIC_CONTENT_FILTER } from '@/lib/content/publicContentFilter';

// What a card in a list needs. The page body and its translations (15 MB for
// the whole list) belong to /api/attraction-pages/[slug], which also answers
// in the visitor's language.
const CARD_FIELDS = {
  title: 1, slug: 1, urlType: 1, parentPage: 1, pageType: 1, categoryId: 1,
  description: 1, gridTitle: 1, gridSubtitle: 1, heroImage: 1, images: { $slice: 1 },
  featured: 1, createdAt: 1, updatedAt: 1,
} as const;

// A caller that asks for no page still gets every published page today; the
// ceiling only bounds growth, and `pagination.hasMore` says when it is reached.
export const DEFAULT_LIST_LIMIT = 500;

function wholeNumber(value: string | null, fallback: number, maximum: number): number {
  if (value === null || !/^\d{1,6}$/.test(value)) return fallback;
  return Math.min(Math.max(Number(value), 1), maximum);
}

export async function listPublicAttractionPages(
  searchParams: URLSearchParams,
  scope: { pageType?: 'attraction' | 'category' } = {},
) {
  const limit = wholeNumber(searchParams.get('limit'), DEFAULT_LIST_LIMIT, DEFAULT_LIST_LIMIT);
  const page = wholeNumber(searchParams.get('page'), 1, 100_000);
  const query = { ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER, ...scope };

  const [pages, total] = await Promise.all([
    AttractionPage.find(query, CARD_FIELDS)
      // `_id` settles ties, so no page is repeated or skipped between requests.
      .sort({ featured: -1, createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AttractionPage.countDocuments(query),
  ]);

  const categoryIds = [...new Set(pages.flatMap((item) => (item.categoryId ? [String(item.categoryId)] : [])))];
  const categories = categoryIds.length
    ? await Category.find({ _id: { $in: categoryIds }, ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER })
      .select('name slug')
      .lean()
    : [];
  const categoryById = new Map(categories.map((category) => [String(category._id), category]));

  return {
    data: pages.map((item) => ({
      ...item,
      categoryId: item.categoryId ? categoryById.get(String(item.categoryId)) ?? null : item.categoryId,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasMore: page * limit < total,
    },
  };
}
