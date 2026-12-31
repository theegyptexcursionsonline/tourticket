// components/AttractionLandingPage.tsx
'use client';

import React, { useState, useMemo } from 'react';
import { averageProvableRating } from '@/lib/tours/ratingDisplay';
import { Link } from '@/i18n/routing';
import Image from 'next/image';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight, Star, Search,
  Grid, List, Award,
  ChevronDown, ChevronUp, CheckCircle,
  Target, Info
} from 'lucide-react';
import { Tour, Review } from '@/types';
import TourCard from '@/components/shared/TourCard';
import { listingFromPrice } from '@/lib/pricing/effectivePrice';
import RelatedInterests from '@/components/RelatedInterests';
import PopularInterestsGrid from '@/components/PopularInterestsGrid';
import { imageMetadataFor } from '@/lib/content/imageMetadata';
import type { ContentFaq, ContentTravelTip, ImageMetadata } from '@/types';
import type { ParentPageValue } from '@/lib/content/contentNavigation';
import { buildContentBreadcrumbs } from '@/lib/content/breadcrumbs';
import ContentBreadcrumbs from '@/components/navigation/ContentBreadcrumbs';
import LinkedPageCardsSection from '@/components/content/LinkedPageCardsSection';
import { normalizePageTemplate, type PageTemplate } from '@/lib/content/pageTemplate';
import { useTranslations } from 'next-intl';
import { useAttractionTemplateCopy } from '@/lib/content/attractionTemplateCopy';

interface AttractionData {
  _id: string;
  title: string;
  slug: string;
  description: string;
  longDescription?: string;
  heroImage: string;
  images?: string[];
  imageMetadata?: ImageMetadata[];
  highlights?: string[];
  features?: string[];
  faqs?: ContentFaq[];
  travelTips?: ContentTravelTip[];
  tours: Tour[];
  totalTours: number;
  reviews: Review[];
  gridTitle: string;
  gridSubtitle?: string;
  linkedPagesTitle?: string;
  linkedPagesSubtitle?: string;
  itemsPerRow?: number;
  showStats: boolean;
  isPublished: boolean;
  featured: boolean;
  pageTemplate?: PageTemplate;
  breadcrumbLabel?: string;
  parentPage?: ParentPageValue | null;
}

export interface LinkedPageCardData {
  id: string;
  title: string;
  description?: string;
  image?: string;
  href: string;
  kind: 'page' | 'category';
}

interface AttractionLandingPageProps {
  attraction: AttractionData;
  linkedPages?: LinkedPageCardData[];
}

const QuickInfo = ({ attraction }: { attraction: AttractionData }) => {
  // Only figures this page can back — the hero used to pin an invented
  // rating next to a real 0-review count plus a canned duration claim.
  const copy = useAttractionTemplateCopy();
  const reviews = attraction.reviews || [];
  const totalReviews = reviews.length;
  const ratedReviews = reviews.filter(r => typeof r.rating === 'number');
  // Page reviews first, else trips whose rating real reviews back. Trip
  // ratings alone are admin-set (every trip carried 4.5 with no review), so
  // the Karnak hero showed 4.5 that nobody gave.
  const avgRating = ratedReviews.length > 0
    ? (ratedReviews.reduce((acc, r) => acc + (r.rating || 0), 0) / ratedReviews.length).toFixed(1)
    : averageProvableRating(attraction.tours);
  const showActivities = attraction.totalTours > 0;

  if (!avgRating && !showActivities) return null;

  // This row sits on the dark hero image, so it must use light-on-dark
  // colours. It previously used slate-600/700, which was unreadable.
  return (
    <div className="flex flex-wrap items-center gap-6 text-sm">
      {avgRating && (
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1">
            <Star className="w-5 h-5 text-yellow-400 fill-current" />
            <span className="font-bold text-lg text-white">{avgRating}</span>
          </div>
          {totalReviews > 0 && (
            <span className="text-white/80">
              ({copy.reviewsCount(totalReviews)})
            </span>
          )}
        </div>
      )}

      {avgRating && showActivities && <div className="h-4 w-px bg-white/40" />}

      {showActivities && (
        <div className="flex items-center gap-2">
          <Target className="w-5 h-5 text-white/90" />
          <span className="text-white font-medium">
            {copy.activitiesCount(attraction.totalTours)}
          </span>
        </div>
      )}
    </div>
  );
};

const ExpandableDescription = ({ attraction }: { attraction: AttractionData }) => {
  const copy = useAttractionTemplateCopy();
  const [isExpanded, setIsExpanded] = useState(false);
  const shortDescription = attraction.description;
  const fullDescription = attraction.longDescription || attraction.description;
  const hasMore = fullDescription.length > shortDescription.length;

  return (
    <div className="max-w-4xl">
      {/* initial={false}: the introduction is visible in the initial HTML.
          It used to arrive with opacity 0 and show only after scripts ran. */}
      <AnimatePresence mode="wait" initial={false}>
        {!isExpanded ? (
          <motion.div
            key="short"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <p className="text-lg text-slate-700 leading-relaxed mb-4">
              {shortDescription}
            </p>
          </motion.div>
        ) : (
          <motion.div
            key="full"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="space-y-4"
          >
            <p className="text-lg text-slate-700 leading-relaxed">
              {fullDescription}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Highlights must not depend on the expanded state: when a page has no
          long description the expand toggle never renders, which used to make
          these permanently unreachable. */}
      {attraction.highlights && attraction.highlights.length > 0 && (
        <div className="bg-slate-50 rounded-xl p-6 mt-6">
          <h3 className="font-semibold text-slate-900 mb-4 flex items-center gap-2">
            <Info className="w-5 h-5 text-red-600" />
            {copy.whatToExpect}
          </h3>
          <ul className="space-y-2">
            {attraction.highlights.slice(0, 5).map((highlight, index) => (
              <li key={index} className="flex items-start gap-3 text-slate-700">
                <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
                <span>{highlight}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasMore && (
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="inline-flex items-center gap-2 text-red-600 font-semibold hover:text-red-700 transition-colors mt-4"
        >
          {isExpanded ? (
            <>
              {copy.showLess}
              <ChevronUp className="w-5 h-5" />
            </>
          ) : (
            <>
              {copy.readMore}
              <ChevronDown className="w-5 h-5" />
            </>
          )}
        </button>
      )}
    </div>
  );
};

const SearchAndFilter = ({ 
  searchQuery, 
  setSearchQuery, 
  viewMode, 
  setViewMode,
  sortBy,
  setSortBy
}: {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  viewMode: 'grid' | 'list';
  setViewMode: (mode: 'grid' | 'list') => void;
  sortBy: string;
  setSortBy: (sort: string) => void;
}) => {
  const copy = useAttractionTemplateCopy();
  return (
  <div className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
    <div className="flex flex-col md:flex-row items-center gap-3">
      <div className="relative flex-1 w-full">
        <Search className="absolute start-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-slate-400" />
        <input
          type="text"
          placeholder={copy.searchActivities}
          aria-label={copy.searchActivities}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full ps-10 pe-4 py-2.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent text-sm"
        />
      </div>

      <select
        value={sortBy}
        onChange={(e) => setSortBy(e.target.value)}
        className="px-4 py-2.5 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white text-sm min-w-[180px]"
      >
        <option value="featured">{copy.sortMostPopular}</option>
        <option value="price_low">{copy.sortPriceLow}</option>
        <option value="price_high">{copy.sortPriceHigh}</option>
        <option value="rating">{copy.sortTopRated}</option>
        <option value="duration">{copy.sortDuration}</option>
        <option value="newest">{copy.sortNewest}</option>
      </select>

      <div className="flex gap-1 bg-slate-100 rounded-lg p-1">
        <button
          onClick={() => setViewMode('grid')}
          aria-label={copy.gridView}
          aria-pressed={viewMode === 'grid'}
          className={`p-2 rounded transition-all ${
            viewMode === 'grid' 
              ? 'bg-white text-red-600 shadow-sm' 
              : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          <Grid className="w-4 h-4" />
        </button>
        <button
          onClick={() => setViewMode('list')}
          aria-label={copy.listView}
          aria-pressed={viewMode === 'list'}
          className={`p-2 rounded transition-all ${
            viewMode === 'list' 
              ? 'bg-white text-red-600 shadow-sm' 
              : 'text-slate-500 hover:text-slate-700'
          }`}
        >
          <List className="w-4 h-4" />
        </button>
      </div>
    </div>
  </div>
  );
};

const ReviewsSection = ({ reviews }: { reviews: Review[] }) => {
  const copy = useAttractionTemplateCopy();
  const [showAllReviews, setShowAllReviews] = useState(false);
  const displayedReviews = showAllReviews ? reviews : reviews.slice(0, 6);

  if (!reviews || reviews.length === 0) {
    return null;
  }

  return (
    <section className="py-16 bg-white">
      <div className="container mx-auto px-6">
        <motion.div
          initial={false}
          animate={{ opacity: 1, y: 0 }}
          className="mb-10"
        >
          <h2 className="text-3xl font-bold text-slate-900 mb-2">
            {copy.reviewsTitle}
          </h2>
          <p className="text-slate-600">
            {copy.reviewsSubtitle}
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-8">
          {displayedReviews.map((review, index) => (
            <motion.div
              key={review._id}
              initial={false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.05 }}
              className="bg-slate-50 p-6 rounded-xl border border-slate-200 hover:border-slate-300 transition-all"
            >
              <div className="flex items-start justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-gradient-to-r from-red-500 to-red-600 rounded-full flex items-center justify-center text-white font-bold text-sm">
                    {review.userName ? review.userName.charAt(0).toUpperCase() : 'A'}
                  </div>
                  <div>
                    <h4 className="font-semibold text-slate-900 text-sm">{review.userName || copy.anonymous}</h4>
                    <div className="flex items-center gap-1">
                      {[...Array(5)].map((_, i) => (
                        <Star
                          key={i}
                          className={`w-3.5 h-3.5 ${
                            i < review.rating ? 'text-yellow-400 fill-current' : 'text-slate-300'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              
              {review.title && (
                <h5 className="font-semibold text-slate-800 mb-2 text-sm">{review.title}</h5>
              )}
              
              <p className="text-slate-600 text-sm leading-relaxed line-clamp-3">
                {review.comment}
              </p>
              
              <div className="text-xs text-slate-500 mt-3">
                {new Date(review.createdAt || review.date || '').toLocaleDateString(copy.dateLocale, { 
                  month: 'short', 
                  year: 'numeric' 
                })}
              </div>
            </motion.div>
          ))}
        </div>

        {reviews.length > 6 && (
          <div className="text-center">
            <button
              onClick={() => setShowAllReviews(!showAllReviews)}
              className="inline-flex items-center gap-2 px-6 py-2.5 border-2 border-slate-300 text-slate-700 font-semibold rounded-lg hover:border-slate-400 transition-colors"
            >
              {showAllReviews ? (
                <>
                  {copy.showLess}
                  <ChevronUp className="w-4 h-4" />
                </>
              ) : (
                <>
                  {copy.showAllReviews(reviews.length)}
                  <ChevronDown className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </section>
  );
};

// Phones and tablets: the hero is sized by its content (breadcrumb, badge,
// title and quick facts). The tall picture with the immersive copy pinned to
// its bottom edge is a large-screen treatment only; on a phone it left a band
// of empty picture above the copy and pushed the trips further down.
const ATTRACTION_HERO_HEIGHT: Record<PageTemplate, string> = {
  immersive: 'lg:min-h-[76vh]',
  editorial: 'lg:min-h-[560px]',
  classic: '',
};
// The header is fixed over the top of the hero (64 px on a phone), so the copy
// starts below it: pt-24 on phones, as on the category and destination heroes.
const ATTRACTION_HERO_CONTENT: Record<PageTemplate, string> = {
  immersive: 'items-center pt-24 pb-10 sm:pt-28 sm:pb-12 lg:min-h-[76vh] lg:items-end lg:py-24',
  editorial: 'items-center pt-24 pb-10 sm:pt-28 sm:pb-12 lg:min-h-[560px] lg:py-20',
  classic: 'pt-24 pb-10 sm:pt-28 sm:pb-12 md:py-24',
};

const AttractionLandingPage: React.FC<AttractionLandingPageProps> = ({ attraction, linkedPages }) => {
  const pageTemplate = normalizePageTemplate(attraction.pageTemplate);
  const copy = useAttractionTemplateCopy();
  const t = useTranslations();
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(pageTemplate === 'editorial' ? 'list' : 'grid');
  const [sortBy, setSortBy] = useState('featured');
  const heroSeo = imageMetadataFor(attraction.heroImage, attraction.imageMetadata, attraction.title);
  const breadcrumbs = buildContentBreadcrumbs({
    currentTitle: attraction.title,
    breadcrumbLabel: attraction.breadcrumbLabel,
    parentPage: attraction.parentPage,
    rootLabel: copy.attractionsRoot,
    rootHref: '/attractions',
    homeLabel: t('tourPage.home'),
  });
  const gridColumns = attraction.itemsPerRow === 2
    ? 'md:grid-cols-2'
    : attraction.itemsPerRow === 3
      ? 'md:grid-cols-2 lg:grid-cols-3'
      : attraction.itemsPerRow && attraction.itemsPerRow >= 5
        ? 'md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'
        : 'md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';

  const filteredAndSortedTours = useMemo(() => {
    const filtered = attraction.tours?.filter(tour =>
      tour.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      tour.description?.toLowerCase().includes(searchQuery.toLowerCase())
    ) || [];

    switch (sortBy) {
      case 'price_low':
        filtered.sort((a, b) => (listingFromPrice(a) ?? Number.POSITIVE_INFINITY) - (listingFromPrice(b) ?? Number.POSITIVE_INFINITY));
        break;
      case 'price_high':
        filtered.sort((a, b) => (listingFromPrice(b) ?? -1) - (listingFromPrice(a) ?? -1));
        break;
      case 'rating':
        filtered.sort((a, b) => (b.rating || 0) - (a.rating || 0));
        break;
      case 'duration':
        filtered.sort((a, b) => a.duration.localeCompare(b.duration));
        break;
      case 'newest':
        filtered.sort((a, b) => new Date(b.createdAt || '').getTime() - new Date(a.createdAt || '').getTime());
        break;
      default:
        filtered.sort((a, b) => {
          if (a.isFeatured && !b.isFeatured) return -1;
          if (!a.isFeatured && b.isFeatured) return 1;
          return (b.rating || 0) - (a.rating || 0);
        });
    }

    return filtered;
  }, [attraction.tours, searchQuery, sortBy]);

  return (
    <main data-page-template={pageTemplate} className={`min-h-screen ${pageTemplate === 'editorial' ? 'bg-[#f7f4ee]' : pageTemplate === 'immersive' ? 'bg-slate-950' : 'bg-white'}`}>
      {/* Clean Hero Section */}
      <section data-attraction-hero className={`relative overflow-hidden bg-slate-900 ${ATTRACTION_HERO_HEIGHT[pageTemplate]}`}>
        <div className="absolute inset-0">
          <Image
            src={attraction.heroImage}
            alt={heroSeo.alt}
            title={heroSeo.title}
            fill
            className={`object-cover ${pageTemplate === 'immersive' ? 'opacity-70' : pageTemplate === 'editorial' ? 'opacity-55 lg:object-[70%_center]' : 'opacity-40'}`}
            priority
            fetchPriority="high"
            sizes="100vw"
          />
        </div>
        
        <div className={`relative z-10 container mx-auto flex px-6 ${ATTRACTION_HERO_CONTENT[pageTemplate]}`}>
          <motion.div
            initial={false}
            animate={{ opacity: 1, y: 0 }}
            className={`min-w-0 ${pageTemplate === 'editorial' ? 'max-w-2xl rounded-[2rem] border border-white/15 bg-slate-950/80 p-7 shadow-2xl backdrop-blur-md sm:p-10' : pageTemplate === 'immersive' ? 'max-w-5xl lg:pb-6' : 'max-w-4xl'}`}
          >
            <div className="mb-5"><ContentBreadcrumbs items={breadcrumbs} tone="dark" /></div>
            <div className="inline-flex items-center gap-2 bg-white/10 backdrop-blur-sm rounded-full px-4 py-1.5 text-sm font-medium text-white mb-6">
              <Award className="w-4 h-4" />
              <span>{copy.popularAttraction}</span>
            </div>
            
            <h1 className={`${pageTemplate === 'immersive' ? 'text-4xl sm:text-5xl md:text-7xl lg:text-8xl' : 'text-4xl md:text-5xl lg:text-6xl'} font-bold text-white mb-6 leading-[1.02] tracking-tight [overflow-wrap:anywhere]`}>
              {attraction.title}
            </h1>
            
            <QuickInfo attraction={attraction} />
          </motion.div>
        </div>
      </section>

      {attraction.images && attraction.images.length > 0 && (
        <section className={`py-12 ${pageTemplate === 'immersive' ? 'bg-slate-950' : pageTemplate === 'editorial' ? 'bg-[#f7f4ee]' : 'bg-slate-50'}`}>
          <div className="container mx-auto px-6">
            <h2 className={`text-3xl font-bold mb-6 ${pageTemplate === 'immersive' ? 'text-white' : 'text-slate-900'}`}>{copy.gallery}</h2>
            <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${pageTemplate === 'editorial' ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
              {attraction.images.map((image, index) => {
                const seo = imageMetadataFor(image, attraction.imageMetadata, `${attraction.title} ${index + 1}`);
                return (
                  <div key={`${image}-${index}`} className={`relative overflow-hidden rounded-2xl ${index === 0 ? 'col-span-2 row-span-2 min-h-72' : 'min-h-36'}`}>
                    <Image src={image} alt={seo.alt} title={seo.title} fill className="object-cover transition-transform duration-500 hover:scale-105" sizes="(max-width: 1024px) 50vw, 25vw" />
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Description Section */}
      <section className={`py-12 border-b ${pageTemplate === 'immersive' ? 'border-white/10 bg-white text-slate-900 lg:mx-auto lg:my-8 lg:max-w-6xl lg:rounded-[2rem]' : pageTemplate === 'editorial' ? 'border-stone-200 bg-[#f7f4ee]' : 'border-slate-200 bg-white'}`}>
        <div className="container mx-auto px-6">
          <ExpandableDescription attraction={attraction} />
        </div>
      </section>

      {/* Features Grid */}
      {attraction.features && attraction.features.length > 0 && (
        <section className={`py-12 ${pageTemplate === 'immersive' ? 'bg-slate-900' : pageTemplate === 'editorial' ? 'bg-white' : 'bg-slate-50'}`}>
          <div className="container mx-auto px-6">
            <h2 className={`text-2xl font-bold mb-6 ${pageTemplate === 'immersive' ? 'text-white' : 'text-slate-900'}`}>
              {copy.whatMakesThisSpecial}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {attraction.features.slice(0, 6).map((feature, index) => (
                <div
                  key={index}
                  className={`flex items-start gap-3 bg-white p-4 border border-slate-200 ${pageTemplate === 'editorial' ? 'rounded-none border-x-0 border-t-0' : 'rounded-xl'} ${pageTemplate === 'immersive' ? 'shadow-xl shadow-black/15' : ''}`}
                >
                  <div className="w-8 h-8 bg-red-100 text-red-600 rounded-full flex items-center justify-center flex-shrink-0">
                    <CheckCircle className="w-4 h-4" />
                  </div>
                  <p className="text-slate-700 text-sm leading-relaxed">{feature}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Tours Section */}
      {attraction.tours && attraction.tours.length > 0 && (
        <section id="tours" className={`py-12 ${pageTemplate === 'immersive' ? 'bg-white rounded-t-[2.5rem]' : pageTemplate === 'editorial' ? 'bg-[#f7f4ee]' : 'bg-white'}`}>
          <div className="container mx-auto px-6">
            <div className="mb-8">
              <h2 className="text-3xl font-bold text-slate-900 mb-2">
                {attraction.gridTitle || copy.availableActivities}
              </h2>
              {attraction.gridSubtitle && (
                <p className="text-slate-600">{attraction.gridSubtitle}</p>
              )}
            </div>

            <SearchAndFilter
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              viewMode={viewMode}
              setViewMode={setViewMode}
              sortBy={sortBy}
              setSortBy={setSortBy}
            />

            <div className="text-sm text-slate-600 mb-6">
              {copy.resultsCount(filteredAndSortedTours.length)}
            </div>

            {filteredAndSortedTours.length > 0 ? (
              <div className={`grid grid-cols-1 ${gridColumns} gap-6`}>
                {filteredAndSortedTours.map((tour) => (
                  <TourCard key={tour._id} tour={tour} />
                ))}
              </div>
            ) : (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-center py-16 bg-slate-50 rounded-xl"
              >
                <Search className="w-12 h-12 text-slate-400 mx-auto mb-4" />
                <h3 className="text-lg font-semibold text-slate-700 mb-2">{copy.noActivitiesFound}</h3>
                <p className="text-slate-500 mb-4">
                  {searchQuery ? copy.tryAdjustingSearch : copy.checkBackSoon}
                </p>
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="text-red-600 font-semibold hover:text-red-700"
                  >
                    {copy.clearSearch}
                  </button>
                )}
              </motion.div>
            )}
          </div>
        </section>
      )}

      {attraction.travelTips && attraction.travelTips.length > 0 && (
        <section className="py-12 bg-white">
          <div className="container mx-auto px-6 max-w-5xl">
            <h2 className="text-3xl font-bold text-slate-900 mb-6">{copy.travelTips}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {attraction.travelTips.map((tip, index) => (
                <article key={`${tip.title}-${index}`} className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
                  <h3 className="font-semibold text-slate-900">{tip.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{tip.content}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {attraction.faqs && attraction.faqs.length > 0 && (
        <section className="py-12 bg-slate-50">
          <div className="container mx-auto px-6 max-w-4xl">
            <h2 className="text-3xl font-bold text-slate-900 mb-6">{copy.faqTitle}</h2>
            <div className="space-y-3">
              {attraction.faqs.map((faq, index) => (
                <details key={`${faq.question}-${index}`} className="group rounded-2xl border border-slate-200 bg-white p-5">
                  <summary className="cursor-pointer list-none font-semibold text-slate-900 flex items-center justify-between gap-4">
                    {faq.question}
                    <ChevronDown className="h-5 w-5 text-slate-400 transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">{faq.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}

      <LinkedPageCardsSection
        pages={linkedPages || []}
        title={attraction.linkedPagesTitle}
        subtitle={attraction.linkedPagesSubtitle}
      />

      {/* Reviews Section */}
      {attraction.reviews && attraction.reviews.length > 0 && (
        <ReviewsSection reviews={attraction.reviews} />
      )}

      {/* Related Interests */}
      <div className="bg-slate-50">
        <RelatedInterests 
          currentSlug={attraction.slug}
          limit={6}
          title={copy.similarAttractions}
          subtitle={copy.similarAttractionsSubtitle}
        />
      </div>

      {/* Popular Interests */}
      <PopularInterestsGrid 
        limit={8}
        showFeaturedOnly={true}
        title={copy.topExperiences}
        subtitle={copy.topExperiencesSubtitle}
        columns={4}
      />

      {/* Simple CTA */}
      <section className="py-16 bg-red-600 text-white">
        <div className="container mx-auto px-6 text-center">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="max-w-3xl mx-auto"
          >
            <h2 className="text-3xl md:text-4xl font-bold mb-4">
              {copy.readyToExplore(attraction.title)}
            </h2>
            <p className="text-lg mb-8 opacity-90">
              {copy.bookNowMemories}
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Link
                href="#tours"
                className="inline-flex items-center justify-center gap-2 px-8 py-3 bg-white text-red-600 font-semibold rounded-lg hover:bg-slate-100 transition-all"
              >
                {copy.viewAllActivities}
                <ArrowRight className="w-5 h-5 rtl:rotate-180" />
              </Link>
              <Link
                href="/contact"
                className="inline-flex items-center justify-center gap-2 px-8 py-3 border-2 border-white text-white font-semibold rounded-lg hover:bg-white/10 transition-all"
              >
                {copy.contactUs}
              </Link>
            </div>
          </motion.div>
        </div>
      </section>
    </main>
  );
};

export default AttractionLandingPage;
