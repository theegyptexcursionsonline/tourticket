// app/search/page.tsx
import { Suspense } from 'react';
import { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import SearchClient from './SearchClient';
import dbConnect from '@/lib/dbConnect';
import Category from '@/lib/models/Category';
import Destination from '@/lib/models/Destination';
import Tour from '@/lib/models/Tour';
import { Loader2 } from 'lucide-react';
import { filterVisibleTaxonomyEntries } from '@/lib/utils/taxonomy';
import { localizeEntityFields } from '@/lib/i18n/contentLocalization';
import { selectLocalizedTaxonomyEntries } from '@/lib/i18n/localizedCollections';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { PUBLIC_CONTENT_FILTER } from '@/lib/content/publicContentFilter';
import { tourCardRating } from '@/lib/tours/ratingDisplay';
import { PRIVATE_ROUTE_METADATA } from '@/lib/seo/privateRouteMetadata';

// Enable ISR with 60 second revalidation for instant page loads
export const revalidate = 1800; // 30 min — storefront content; edge serves stale-while-revalidate so clicks stay instant

interface SearchPageProps {
  params: Promise<{ locale: string }>;
}

// Generate locale-aware metadata for SEO
export async function generateMetadata({ params }: SearchPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'searchPage.meta' });

  return {
    ...PRIVATE_ROUTE_METADATA,
    title: t('title'),
    description: t('description'),
    openGraph: {
      title: t('openGraphTitle'),
      description: t('openGraphDescription'),
      type: 'website',
    },
    // Search-result combinations are unbounded and should not compete with
    // catalogue landing pages in the index.
  };
}

// The filter boxes print a name; the bodies and translations of every category
// and destination travelled with it and made the page 0.9 MB.
const filterChoices = (items: Array<Record<string, unknown>>) =>
    items.map(({ _id, name, slug }) => ({ _id, name, slug })) as never[];

async function getFilters(locale: string) {
    // Skip database fetch during build if MONGODB_URI is not set
    if (!process.env.MONGODB_URI) {
        console.warn('⚠️ Skipping search filters fetch - MONGODB_URI not set');
        return { categories: [], destinations: [], hasRatings: false };
    }

    try {
        await dbConnect();
        const tours = await Tour.find({ ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER })
            .select('category destination rating reviewCount')
            .lean();

        const categoryIds = Array.from(
            new Set(
                tours.flatMap((tour) =>
                    Array.isArray(tour.category)
                        ? tour.category.map((id) => String(id))
                        : tour.category
                            ? [String(tour.category)]
                            : []
                )
            )
        );

        const destinationIds = Array.from(
            new Set(
                tours
                    .map((tour) => (tour.destination ? String(tour.destination) : null))
                    .filter(Boolean)
            )
        );

        const [categories, destinations] = await Promise.all([
            categoryIds.length
                ? Category.find({
                    ...DEFAULT_TENANT_FILTER,
                    ...PUBLIC_CONTENT_FILTER,
                    _id: { $in: categoryIds }
                }).sort({ order: 1, name: 1 }).lean()
                : [],
            destinationIds.length
                ? Destination.find({
                    _id: { $in: destinationIds },
                    ...DEFAULT_TENANT_FILTER,
                    ...PUBLIC_CONTENT_FILTER,
                }).sort({ featured: -1, name: 1 }).lean()
                : []
        ]);

        return {
            hasRatings: tours.some((tour) => tourCardRating(tour) !== null),
            categories: filterChoices(JSON.parse(JSON.stringify(filterVisibleTaxonomyEntries(
              selectLocalizedTaxonomyEntries(
                categories as Record<string, unknown>[],
                locale,
                ['name', 'description', 'longDescription', 'highlights', 'features', 'metaTitle', 'metaDescription']
              ).map((category: Record<string, unknown>) =>
                localizeEntityFields(category, locale, [
                  'name',
                  'description',
                  'longDescription',
                  'highlights',
                  'features',
                  'metaTitle',
                  'metaDescription',
                ])
              )
            )))),
            destinations: filterChoices(JSON.parse(JSON.stringify(filterVisibleTaxonomyEntries(
              selectLocalizedTaxonomyEntries(
                destinations as Record<string, unknown>[],
                locale,
                ['name', 'country', 'description', 'longDescription', 'highlights', 'thingsToDo', 'metaTitle', 'metaDescription']
              ).map((destination: Record<string, unknown>) =>
                localizeEntityFields(destination, locale, [
                  'name',
                  'country',
                  'description',
                  'longDescription',
                  'highlights',
                  'thingsToDo',
                  'metaTitle',
                  'metaDescription',
                ])
              )
            )))),
        };
    } catch (error) {
        console.error("Failed to fetch filters:", error);
        return { categories: [], destinations: [], hasRatings: false };
    }
}

// A fallback component to show while the client component is loading
function Loading({ label }: { label: string }) {
    return (
        <div className="flex items-center justify-center min-h-screen">
            <Loader2 className="h-12 w-12 animate-spin text-red-600" />
            <p className="ml-4 text-slate-500">{label}</p>
        </div>
    );
}

export default async function SearchPage({ params }: SearchPageProps) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: 'searchPage' });
    const { categories, destinations, hasRatings } = await getFilters(locale);

    return (
        <Suspense fallback={<Loading label={t('loadingTours')} />}>
            <SearchClient
                initialTours={[]}
                categories={categories}
                destinations={destinations}
                hasRatings={hasRatings}
            />
        </Suspense>
    );
}
