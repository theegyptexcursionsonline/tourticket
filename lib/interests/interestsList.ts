// Public interests list (categories + attraction pages with their tour counts),
// shared by /api/interests.
import dbConnect from '@/lib/dbConnect';
import Category from '@/lib/models/Category';
import Tour from '@/lib/models/Tour';
import AttractionPage from '@/lib/models/AttractionPage';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { DEFAULT_TENANT_ID } from '@/lib/tenant/tenantScope';
import { unstable_cache } from 'next/cache';
import { CATEGORY_PAGES_TAG } from '@/lib/storefront/revalidateTourStorefront';
import { localizeEntityFields } from '@/lib/i18n/contentLocalization';
import { defaultLocale, locales } from '@/i18n/config';

// The list counts tours per category and per attraction page. The result only feeds discovery
// cards (names, pictures, counts; no prices or availability), so it is kept
// for five minutes like the category pages, and a tour save clears it through
// the same tag. Names come in the visitor's language (Arabic pages showed
// "Aswan Tours" on cards whose category has an Arabic name); counts still
// match on the English title, as before.
export const INTERESTS_REVALIDATE_SECONDS = 300;
export const INTERESTS_CACHE_KEY = ['interests-api', DEFAULT_TENANT_ID];

// Of the translations, only the name on the card: every language of 300 pages is megabytes.
const CATEGORY_FIELDS = 'name slug heroImage featured urlType parentPage';
const ATTRACTION_FIELDS = 'title slug keywords heroImage featured urlType parentPage';
const nameWording = (locale: string, field: 'name' | 'title') =>
  [...new Set([locale, defaultLocale])].map((language) => ` translations.${language}.${field}`).join('');

/** A supported site language, or the default for anything else. */
export function interestsLocale(value: string | null | undefined): string {
  return value && (locales as readonly string[]).includes(value) ? value : defaultLocale;
}

const localizedName = (doc: object, field: 'name' | 'title', locale: string): string =>
  String(localizeEntityFields(doc as Record<string, unknown>, locale, [field])[field] ?? '');

export async function loadInterests(locale: string = defaultLocale) {
    await dbConnect();

    const categories = await Category.find({ isPublished: true, archivedAt: null, ...DEFAULT_TENANT_FILTER })
      .select(CATEGORY_FIELDS + nameWording(locale, 'name'))
      .lean();

    const attractionPages = await AttractionPage.find({
      isPublished: true,
      pageType: 'attraction',
      archivedAt: null,
      ...DEFAULT_TENANT_FILTER,
    })
      .select(ATTRACTION_FIELDS + nameWording(locale, 'title'))
      .lean();

    const categoryCounts = await Tour.aggregate<{ _id: unknown; tourCount: number }>([
      { $match: { isPublished: true, archivedAt: null, ...DEFAULT_TENANT_FILTER } },
      { $unwind: '$category' },
      { $group: { _id: '$category', tourCount: { $sum: 1 } } },
    ]);
    const countByCategory = new Map(categoryCounts.map((row) => [String(row._id), row.tourCount]));
    const categoriesWithCounts = categories.map((category) => ({
      type: 'category' as const,
      name: localizedName(category, 'name', locale),
      slug: category.slug,
      products: countByCategory.get(String(category._id)) || 0,
      _id: category._id,
      image: category.heroImage,
      featured: category.featured,
      urlType: category.urlType,
      parentPage: category.parentPage,
    }));

    // One read of this site's titles and tags, then the matching here. The count
    // that ran for each of some 300 pages took 11-13 s whenever the kept list had
    // expired, and its own `$or` replaced the site filter's, so it counted every
    // other site's tours too.
    const tours = await Tour.find({ isPublished: true, archivedAt: null, ...DEFAULT_TENANT_FILTER })
      .select('title tags')
      .lean();
    const searchable = tours.map((tour) => ({
      title: String(tour.title ?? '').toLowerCase(),
      tags: (Array.isArray(tour.tags) ? tour.tags : []).map((tag) => String(tag).toLowerCase()),
    }));

    // A page counts the tours whose title holds its own title or one of its
    // keywords, or that carry a tag holding a keyword.
    const attractionsWithCounts = attractionPages.map((page) => {
      const title = String(page.title ?? '').toLowerCase();
      const keywords = (Array.isArray(page.keywords) ? page.keywords : [])
        .filter((keyword) => typeof keyword === 'string' && keyword.trim().length > 0)
        .map((keyword) => keyword.toLowerCase());
      const products = searchable.filter((tour) => (title !== '' && tour.title.includes(title))
        || keywords.some((keyword) => tour.title.includes(keyword) || tour.tags.some((tag) => tag.includes(keyword)))).length;
      return {
        type: 'attraction' as const,
        name: localizedName(page, 'title', locale),
        slug: page.slug,
        products,
        _id: page._id,
        featured: page.featured,
        image: page.heroImage,
        urlType: page.urlType,
        parentPage: page.parentPage,
      };
    });

    // Combine categories and attractions
    const allInterests = [...categoriesWithCounts, ...attractionsWithCounts]
      .filter((interest) => interest.products > 0);

    // Sort by featured first, then by product count, then by name
    allInterests.sort((a, b) => {
      if (a.featured && !b.featured) return -1;
      if (!a.featured && b.featured) return 1;
      if (b.products !== a.products) {
        return b.products - a.products;
      }
      return a.name.localeCompare(b.name, locale);
    });

    return allInterests;
}

export function getCachedInterests(locale: string = defaultLocale) {
  const language = interestsLocale(locale);
  return unstable_cache(() => loadInterests(language), [...INTERESTS_CACHE_KEY, language], {
    revalidate: INTERESTS_REVALIDATE_SECONDS,
    tags: [CATEGORY_PAGES_TAG],
  })();
}
