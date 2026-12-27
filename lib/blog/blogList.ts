import dbConnect from '@/lib/dbConnect';
import Blog from '@/lib/models/Blog';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { BLOG_CATEGORIES, BLOG_PAGE_SIZE } from '@/lib/blog/blogDisplay';
import { toBlogCard, type BlogCardData } from '@/lib/blog/blogCards';
import { searchWordPattern } from '@/lib/search/tourSearch';

const PUBLISHED = { status: 'published' as const, ...DEFAULT_TENANT_FILTER };

/** What a card shows, and of the translations only this page's language: whole posts are large. */
const cardFields = (locale: string) => [
  'slug', 'title', 'excerpt', 'featuredImage', 'imageMetadata', 'category', 'featured', 'author',
  'readTime', 'views', 'likes', 'publishedAt', 'tags',
  `translations.${locale}.title`, `translations.${locale}.excerpt`,
].join(' ');

const cards = (posts: unknown, locale: string): BlogCardData[] =>
  (JSON.parse(JSON.stringify(posts)) as Record<string, unknown>[]).map((post) => toBlogCard(post, locale));

export interface BlogPageQuery {
  locale: string;
  page?: number;
  search?: string;
  category?: string;
}

/** One page of the published posts, newest first, and how many there are in all. */
export async function readBlogPage({ locale, page = 1, search = '', category = '' }: BlogPageQuery) {
  await dbConnect();
  const words = search.trim().slice(0, 80).split(/\s+/).filter(Boolean).slice(0, 6);
  const filter = {
    ...PUBLISHED,
    ...(category ? { category } : {}),
    ...(words.length
      ? {
          $and: words.map((word) => {
            const match = { $regex: searchWordPattern(word), $options: 'i' };
            return {
              $or: [
                { title: match }, { excerpt: match }, { tags: match },
                { [`translations.${locale}.title`]: match }, { [`translations.${locale}.excerpt`]: match },
              ],
            };
          }),
        }
      : {}),
  };
  const [posts, total] = await Promise.all([
    // The id settles posts published at the same moment, so no page repeats or skips one.
    Blog.find(filter).select(cardFields(locale)).sort({ publishedAt: -1, _id: -1 })
      .skip((page - 1) * BLOG_PAGE_SIZE).limit(BLOG_PAGE_SIZE).lean(),
    Blog.countDocuments(filter),
  ]);
  return { posts: cards(posts, locale), total };
}

export async function readFeaturedPosts(locale: string): Promise<BlogCardData[]> {
  await dbConnect();
  const posts = await Blog.find({ ...PUBLISHED, featured: true })
    .select(cardFields(locale)).sort({ publishedAt: -1, _id: -1 }).limit(3).lean();
  return cards(posts, locale);
}

/** One grouped query instead of one count per category. */
export async function readBlogCategories(): Promise<{ value: string; count: number }[]> {
  await dbConnect();
  const grouped = await Blog.aggregate<{ _id: string; count: number }>([
    { $match: { ...PUBLISHED, category: { $in: [...BLOG_CATEGORIES] } } },
    { $group: { _id: '$category', count: { $sum: 1 } } },
  ]);
  const counts = new Map(grouped.map((row) => [row._id, row.count]));
  return BLOG_CATEGORIES.map((value) => ({ value, count: counts.get(value) ?? 0 })).filter(({ count }) => count > 0);
}
