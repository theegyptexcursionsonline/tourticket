import React from 'react';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import CollectionSchema from '@/components/schema/CollectionSchema';
import BlogClientPage from './BlogClientPage';
import { metadataAlternates } from '@/lib/i18n/seoAlternates';
import { requireRouteLocale } from '@/lib/i18n/routeLocale';
import type { BlogCardData } from '@/lib/blog/blogCards';
import { readBlogCategories, readBlogPage, readFeaturedPosts } from '@/lib/blog/blogList';

export const revalidate = 1800; // 30 min — storefront content; edge serves stale-while-revalidate so clicks stay instant

/** `page` is there on /blog/page/2 and on, which shows this same page (see page/[page]/page.tsx). */
type Props = { params: Promise<{ locale: string; page?: string }> };

function pageNumber(page: string | undefined): number {
  if (page === undefined) return 1;
  // The first page is /blog itself, and only that.
  if (!/^[1-9]\d{0,4}$/.test(page) || page === '1') notFound();
  return Number(page);
}
const pagePath = (page: number) => (page > 1 ? `/blog/page/${page}` : '/blog');

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, page: wanted } = await params;
  // Probes such as /wp-good.php reach here with a fake locale: answer 404, not a server error.
  requireRouteLocale(locale);
  const page = pageNumber(wanted);
  const t = await getTranslations({ locale, namespace: 'blog.meta' });
  const suffix = page > 1 ? ` (${page})` : '';
  return {
    title: `${t('title')}${suffix}`,
    description: t('description'),
    openGraph: {
      title: `${t('ogTitle')}${suffix}`,
      description: t('ogDescription'),
      type: 'website',
    },
    alternates: metadataAlternates(locale, pagePath(page)),
  };
}

async function load(locale: string, page: number) {
  const nothing = {
    posts: [] as BlogCardData[],
    total: 0,
    categories: [] as { value: string; count: number }[],
    featured: [] as BlogCardData[],
  };
  // Skip the database during a build without one.
  if (!process.env.MONGODB_URI) {
    console.warn('⚠️ Skipping blog fetch - MONGODB_URI not set');
    return nothing;
  }
  try {
    const [list, categories, featured] = await Promise.all([
      readBlogPage({ locale, page }),
      readBlogCategories(),
      page === 1 ? readFeaturedPosts(locale) : [],
    ]);
    return { ...list, categories, featured };
  } catch (error) {
    console.error('Failed to fetch blogs:', error);
    // An empty later page means "no such page"; a failed read must not be kept as that.
    if (page > 1) throw error;
    return nothing;
  }
}

export default async function BlogIndexPage({ params }: Props) {
  const { locale, page: wanted } = await params;
  // The page body builds localized links too, so it checks the locale itself: a path such as
  // /api/blog reaches this page with "api" as the locale and must be a 404, not a server error.
  requireRouteLocale(locale);
  const page = pageNumber(wanted);
  const t = await getTranslations({ locale, namespace: 'blog.list' });
  const { posts, total, categories, featured } = await load(locale, page);
  if (page > 1 && posts.length === 0) notFound();

  return (
    <>
      <CollectionSchema
        locale={locale}
        name={t('title')}
        description={t('subtitle')}
        url={pagePath(page)}
        items={posts.map((card) => ({ name: card.title, url: `/blog/${card.slug}`, image: card.featuredImage }))}
      />
      <Header startSolid />
      <main className="min-h-screen pt-20">
        <BlogClientPage blogs={posts} total={total} page={page} categories={categories} featuredPosts={featured} />
      </main>
      <Footer />
    </>
  );
}
