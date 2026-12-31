// app/egypt/page.tsx
import React from 'react';
import Image from 'next/image';
import { Link } from '@/i18n/routing';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { CheckCircle } from 'lucide-react';
import { Tour, Category } from '@/types';
import { readForKeptPage } from '@/lib/content/keptPageRead';
import dbConnect from '@/lib/dbConnect';
import TourModel from '@/lib/models/Tour';
import CategoryModel from '@/lib/models/Category';
import AttractionPageModel from '@/lib/models/AttractionPage';
import EgyptHeroClient from './EgyptHeroClient';
import EgyptToursClient from './EgyptToursClient';
import { attractionPagePath, contentPath } from '@/lib/content/contentUrl';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import type { Metadata } from 'next';
import { metadataAlternates } from '@/lib/i18n/seoAlternates';
import { pageText } from '@/lib/i18n/pageText';
import { requireRouteLocale } from '@/lib/i18n/routeLocale';
import { localizeEntityFields } from '@/lib/i18n/contentLocalization';
import { localizeAttractionTours } from '@/lib/attractionPages/pageContent';
import { attractionTourSelect, spokenFields, toAttractionTourPayload, withSharedPlaces } from '@/lib/content/storefrontTourPayload';
import { publicKinds, publicPlace } from '@/lib/content/publicContentFilter';
import DestinationModel from '@/lib/models/Destination';

interface EgyptAttractionSummary {
  _id: string;
  title: string;
  slug: string;
  description?: string;
  heroImage?: string;
  urlType?: string;
  parentPage?: { slug?: string } | null;
  featured?: boolean;
}

// Enable ISR with 60 second revalidation for instant page loads
export const revalidate = 1800; // 30 min — storefront content; edge serves stale-while-revalidate so clicks stay instant

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  requireRouteLocale(locale);
  const { metaTitle: title, metaDescription: description } = await pageText(locale, 'egypt');
  return {
    title,
    description,
    openGraph: { title, description, type: 'website' },
    alternates: metadataAlternates(locale, '/egypt'),
  };
}

// Gallery tiles are at most a phone's width: the same four photos, saved at
// 800px instead of the full-size originals (one of which was over 10 MB).
const GALLERY = ['/egypt/gallery-1.jpg', '/egypt/gallery-2.jpg', '/egypt/gallery-3.jpg', '/egypt/gallery-4.jpg'];
const GALLERY_SIZES = '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw';

/* ---------- Server-side Data Fetching ---------- */
async function fetchTours(locale: string): Promise<Tour[]> {
  return readForKeptPage('the trips of /egypt', async () => {
    await dbConnect();

    const tours = await TourModel.find({ isPublished: true, archivedAt: null, ...DEFAULT_TENANT_FILTER })
      .sort({ createdAt: -1 })
      .limit(12)
      .select(attractionTourSelect(locale))
      .populate([
        { ...publicPlace(`name slug ${spokenFields(locale, ['name'])}`), model: DestinationModel },
        { ...publicKinds(`name slug ${spokenFields(locale, ['name'])}`), model: CategoryModel },
      ])
      .lean<Record<string, unknown>[]>();

    // The cards in the page's language, and nothing the cards do not show.
    return withSharedPlaces(JSON.parse(JSON.stringify(localizeAttractionTours(tours, locale).map(toAttractionTourPayload)))) as unknown as Tour[];
  }, []);
}

async function fetchCategories(locale: string): Promise<Category[]> {
  return readForKeptPage('the categories of /egypt', async () => {
    await dbConnect();

    const categories = await CategoryModel.find({
      isPublished: true,
      archivedAt: null,
      ...DEFAULT_TENANT_FILTER,
    })
      .sort({ order: 1, name: 1 })
      .select(`name slug urlType parentPage heroImage isPublished ${spokenFields(locale, ['name'])}`)
      .lean()
      .exec();

    const categoryCounts = await TourModel.aggregate<{ _id: unknown; tourCount: number }>([
      { $match: { isPublished: true, archivedAt: null, ...DEFAULT_TENANT_FILTER } },
      { $unwind: '$category' },
      { $group: { _id: '$category', tourCount: { $sum: 1 } } },
    ]);
    const countByCategory = new Map(categoryCounts.map((row) => [String(row._id), row.tourCount]));
    const categoriesWithCounts = categories.map((category) => ({
      ...localizeEntityFields(category as unknown as Record<string, unknown>, locale, ['name']),
      tourCount: countByCategory.get(String(category._id)) || 0,
    }));

    const serializedCategories = JSON.parse(JSON.stringify(categoriesWithCounts)) as (Category & { tourCount: number })[];

    // Filter published categories with tours
    const publishedCategories = serializedCategories.filter(
      (category) => category.isPublished !== false && category.tourCount > 0 && Boolean(category.heroImage)
    );

    // Convert MongoDB documents to plain objects
    return publishedCategories.slice(0, 8);
  }, []);
}

async function fetchAttractions(locale: string): Promise<EgyptAttractionSummary[]> {
  return readForKeptPage('the attractions of /egypt', async () => {
    await dbConnect();
    const pages = await AttractionPageModel.find({
      isPublished: true,
      pageType: 'attraction',
      archivedAt: null,
      ...DEFAULT_TENANT_FILTER,
    })
      .select(`_id title slug description heroImage urlType parentPage featured ${spokenFields(locale, ['title', 'description'])}`)
      .sort({ featured: -1, updatedAt: -1, title: 1 })
      .limit(24)
      .lean();

    return (JSON.parse(JSON.stringify(pages.map((page) => localizeEntityFields(page as unknown as Record<string, unknown>, locale, ['title', 'description'])))) as EgyptAttractionSummary[])
      .filter((page) => Boolean(page.heroImage))
      .slice(0, 8);
  }, []);
}

/* ---------- Server Component (Main Page) ---------- */
export default async function AboutEgyptLanding({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  requireRouteLocale(locale);
  // Fetch data in parallel on the server
  const [tours, categories, attractions, text] = await Promise.all([
    fetchTours(locale),
    fetchCategories(locale),
    fetchAttractions(locale),
    pageText(locale, 'egypt'),
  ]);

  return (
    <>
      <Header />

      <main className="bg-white text-gray-800">
        {/* Hero - Client Component for interactivity */}
        <EgyptHeroClient text={text} />

        {/* Vision */}
        <section className="py-20">
          <div className="max-w-7xl mx-auto px-6 lg:px-8 grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
            <div>
              <h2 className="text-3xl md:text-4xl font-bold text-gray-900 mb-6">{text.visionTitle}</h2>
              <p className="text-lg text-gray-600 mb-4 leading-relaxed">
                {text.vision1}
              </p>
              <p className="text-lg text-gray-600 leading-relaxed">
                {text.vision2}
              </p>
            </div>

            <div className="w-full h-80 relative rounded-2xl overflow-hidden shadow-xl">
              <Image src="/pyramid2.jpg" alt={text.visionImageAlt} fill sizes="(max-width: 768px) 100vw, 50vw" className="object-cover" />
            </div>
          </div>
        </section>

        {/* Features */}
        <section className="py-20 bg-gray-50">
          <div className="max-w-6xl mx-auto px-6 lg:px-8">
            <div className="text-center mb-12">
              <h2 className="text-3xl md:text-4xl font-bold text-gray-900 mb-4">{text.expectTitle}</h2>
              <p className="text-lg text-gray-600">{text.expectText}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {text.features.map((f, i) => (
                <div
                  key={i}
                  className="flex items-start gap-4 bg-white p-6 rounded-xl shadow-md"
                >
                  <div className="flex-shrink-0 mt-1">
                    <CheckCircle className="h-7 w-7 text-amber-500" />
                  </div>
                  <div>
                    <p className="text-lg font-medium text-gray-800">{f}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Gallery */}
        <section className="py-20">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="text-center mb-12">
              <h2 className="text-3xl md:text-4xl font-bold text-gray-900 mb-4">{text.galleryTitle}</h2>
              <p className="text-gray-600">{text.galleryText}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {GALLERY.map((src, idx) => (
                <div
                  key={idx}
                  className="w-full h-64 relative rounded-xl overflow-hidden shadow-lg"
                >
                  <Image
                    src={src}
                    alt={text.gallery[idx]}
                    fill
                    sizes={GALLERY_SIZES}
                    className="object-cover hover:scale-105 transition-transform duration-300"
                  />
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Categories Section */}
        <section className="py-20 bg-gradient-to-b from-white to-gray-50">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="text-center mb-12">
              <h2 className="text-3xl md:text-4xl font-bold text-gray-900 mb-4">{text.categoriesTitle}</h2>
              <p className="text-gray-600 text-lg">{text.categoriesText}</p>
            </div>

            {categories.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {categories.map((category) => (
                  <Link
                    key={category._id}
                    href={contentPath('category', category.slug, category.urlType, null, category.parentPage?.slug)}
                    className="group relative min-h-64 overflow-hidden rounded-2xl border border-gray-100 bg-slate-900 shadow-lg transition-all duration-300 hover:-translate-y-1 hover:shadow-2xl"
                  >
                    <Image
                      src={category.heroImage || '/placeholder-category.jpg'}
                      alt={category.name}
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                      className="object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-900/35 to-transparent" />
                    <div className="absolute inset-x-0 bottom-0 p-5">
                      <h3 className="text-xl font-bold text-white transition-colors group-hover:text-amber-300">
                        {category.name}
                      </h3>
                      <p className="mt-1 text-sm font-medium text-slate-200">
                        {category.tourCount || 0} {category.tourCount === 1 ? text.tour : text.tours}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="text-center py-12">
                <p className="text-gray-500">{text.categoriesNone}</p>
              </div>
            )}
          </div>
        </section>

        {attractions.length > 0 ? (
          <section className="bg-white py-20">
            <div className="mx-auto max-w-7xl px-6 lg:px-8">
              <div className="mb-12 text-center">
                <h2 className="text-3xl font-bold text-gray-900 md:text-4xl">{text.attractionsTitle}</h2>
                <p className="mt-4 text-lg text-gray-600">{text.attractionsText}</p>
              </div>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {attractions.map((attraction) => (
                  <Link
                    key={attraction._id}
                    href={attractionPagePath(attraction.slug, 'attraction', attraction.urlType, null, attraction.parentPage?.slug)}
                    className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-md transition hover:-translate-y-1 hover:shadow-xl"
                  >
                    <div className="relative h-44 bg-slate-200">
                      <Image
                        src={attraction.heroImage || '/placeholder-category.jpg'}
                        alt={attraction.title}
                        fill
                        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                        className="object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    </div>
                    <div className="p-5">
                      <h3 className="text-lg font-bold text-slate-900 group-hover:text-amber-700">{attraction.title}</h3>
                      {attraction.description ? <p className="mt-2 line-clamp-2 text-sm text-slate-600">{attraction.description}</p> : null}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* Tour Listings Section */}
        <section id="tours" className="scroll-mt-24 bg-white py-20">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="text-center mb-12">
              <h2 className="text-3xl md:text-4xl font-bold text-gray-900 mb-4">{text.toursTitle}</h2>
              <p className="text-gray-600 text-lg">{text.toursText}</p>
            </div>

            {/* Client Component for Tours with Booking Interaction */}
            <EgyptToursClient tours={tours} text={text} />
          </div>
        </section>

        {/* FAQ */}
        <section className="py-20">
          <div className="max-w-4xl mx-auto px-6 lg:px-8">
            <div className="text-center mb-8">
              <h2 className="text-3xl md:text-4xl font-bold text-gray-900">{text.faqTitle}</h2>
              <p className="text-gray-600">{text.faqText}</p>
            </div>

            <div className="space-y-4">
              {text.faq.map((f, i) => (
                <details key={i} className="bg-white rounded-xl p-5 shadow-md">
                  <summary className="cursor-pointer text-lg font-medium text-gray-800 list-none">
                    {f.q}
                  </summary>
                  <div className="mt-3 text-gray-600">{f.a}</div>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="py-20" style={{ backgroundColor: '#2147F3' }}>
          <div className="max-w-4xl mx-auto px-6 lg:px-8 text-center">
            <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight sm:text-4xl text-amber-300 mb-4">
              {text.ctaTitle}
            </h2>
            <p className="text-amber-100 mb-8">
              {text.ctaText}
            </p>
            <div>
              <Link
                href="/tours"
                className="inline-block font-bold py-4 px-10 rounded-full text-lg hover:opacity-95 transform hover:scale-105 transition-all duration-300 ease-in-out shadow-xl"
                style={{ color: '#2147F3', backgroundColor: '#FFED4F' }}
              >
                {text.ctaButton}
              </Link>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </>
  );
}
