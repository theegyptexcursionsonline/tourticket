'use client';

import React, { useState, useMemo } from 'react';
import Image from 'next/image';
import { Link } from '@/i18n/routing';
import { Clock, Star, MapPin, Search, X, SlidersHorizontal, Tag } from 'lucide-react';
import { ITour } from '@/lib/models/Tour';
import type { Destination } from '@/types';
import { useSettings } from '@/hooks/useSettings';
import { motion, AnimatePresence } from 'framer-motion';
import { useLocale } from 'next-intl';
import { tourContentPath } from '@/lib/content/contentUrl';
import { listingFromPrice, listingCompareAtPrice } from '@/lib/pricing/effectivePrice';
import { tourCardRating } from '@/lib/tours/ratingDisplay';
import ListingPrice from '@/components/pricing/ListingPrice';

type TourWithDetails = Omit<ITour, 'destination'> & {
  destination?: Destination;
  categories?: { name: string }[];
  reviewCount?: number;
}

interface ToursClientPageProps {
  tours: TourWithDetails[];
}

type ToursPageCopy = {
  heroTitle: string;
  heroSubtitle: (tourCount: number, destinationCount: number) => string;
  searchPlaceholder: string;
  filters: string;
  clearAll: string;
  sortBy: string;
  newestFirst: string;
  priceLowToHigh: string;
  priceHighToLow: string;
  highestRated: string;
  destination: string;
  category: string;
  allDestinations: string;
  allCategories: string;
  showingResults: (filtered: number, total: number) => string;
  noToursFoundTitle: string;
  noToursFoundSubtitle: string;
  clearAllFilters: string;
  discountSuffix: string;
  featured: string;
  perPerson: string;
  viewDetails: string;
};

const TOURS_PAGE_COPY: Record<'en' | 'ar' | 'de' | 'fr' | 'es', ToursPageCopy> = {
  en: {
    heroTitle: 'Explore All Tours',
    heroSubtitle: (tourCount: number, destinationCount: number) =>
      `Discover ${tourCount} handpicked experiences across ${destinationCount} destinations. Your next adventure starts here!`,
    searchPlaceholder: 'Search tours by name or description...',
    filters: 'Filters',
    clearAll: 'Clear all',
    sortBy: 'Sort by:',
    newestFirst: 'Newest First',
    priceLowToHigh: 'Price: Low to High',
    priceHighToLow: 'Price: High to Low',
    highestRated: 'Highest Rated',
    destination: 'Destination',
    category: 'Category',
    allDestinations: 'All Destinations',
    allCategories: 'All Categories',
    showingResults: (filtered: number, total: number) =>
      `Showing ${filtered} of ${total} tours`,
    noToursFoundTitle: 'No tours found',
    noToursFoundSubtitle: 'Try adjusting your filters or search query',
    clearAllFilters: 'Clear All Filters',
    discountSuffix: 'OFF',
    featured: 'Featured',
    perPerson: 'per person',
    viewDetails: 'View Details',
  },
  de: {
    heroTitle: 'Alle Touren Entdecken',
    heroSubtitle: (tourCount: number, destinationCount: number) =>
      `Entdecken Sie ${tourCount} sorgfältig ausgewählte Erlebnisse in ${destinationCount} Reisezielen. Ihr nächstes Abenteuer beginnt hier.`,
    searchPlaceholder: 'Touren nach Name oder Beschreibung suchen...',
    filters: 'Filter',
    clearAll: 'Alles löschen',
    sortBy: 'Sortieren nach:',
    newestFirst: 'Neueste zuerst',
    priceLowToHigh: 'Preis: niedrig nach hoch',
    priceHighToLow: 'Preis: hoch nach niedrig',
    highestRated: 'Beste Bewertung',
    destination: 'Reiseziel',
    category: 'Kategorie',
    allDestinations: 'Alle Reiseziele',
    allCategories: 'Alle Kategorien',
    showingResults: (filtered: number, total: number) =>
      `${filtered} von ${total} Touren werden angezeigt`,
    noToursFoundTitle: 'Keine Touren gefunden',
    noToursFoundSubtitle: 'Versuchen Sie, Ihre Filter oder Suchbegriffe anzupassen',
    clearAllFilters: 'Alle Filter löschen',
    discountSuffix: 'RABATT',
    featured: 'Empfohlen',
    perPerson: 'pro Person',
    viewDetails: 'Details ansehen',
  },
  fr: {
    heroTitle: 'Toutes les excursions',
    heroSubtitle: (tourCount: number, destinationCount: number) =>
      `Découvrez ${tourCount} expériences choisies avec soin dans ${destinationCount} destinations. Votre prochaine aventure commence ici !`,
    searchPlaceholder: 'Rechercher une excursion par nom ou description...',
    filters: 'Filtres',
    clearAll: 'Tout effacer',
    sortBy: 'Trier par :',
    newestFirst: 'Les plus récentes',
    priceLowToHigh: 'Prix croissant',
    priceHighToLow: 'Prix décroissant',
    highestRated: 'Les mieux notées',
    destination: 'Destination',
    category: 'Catégorie',
    allDestinations: 'Toutes les destinations',
    allCategories: 'Toutes les catégories',
    showingResults: (filtered: number, total: number) =>
      `${filtered} excursions affichées sur ${total}`,
    noToursFoundTitle: 'Aucune excursion trouvée',
    noToursFoundSubtitle: 'Modifiez vos filtres ou votre recherche',
    clearAllFilters: 'Effacer tous les filtres',
    discountSuffix: 'DE REMISE',
    featured: 'À la une',
    perPerson: 'par personne',
    viewDetails: 'Voir les détails',
  },
  es: {
    heroTitle: 'Todos los tours',
    heroSubtitle: (tourCount: number, destinationCount: number) =>
      `Descubre ${tourCount} experiencias seleccionadas en ${destinationCount} destinos. ¡Tu próxima aventura empieza aquí!`,
    searchPlaceholder: 'Buscar tours por nombre o descripción...',
    filters: 'Filtros',
    clearAll: 'Borrar todo',
    sortBy: 'Ordenar por:',
    newestFirst: 'Más recientes',
    priceLowToHigh: 'Precio: de menor a mayor',
    priceHighToLow: 'Precio: de mayor a menor',
    highestRated: 'Mejor valorados',
    destination: 'Destino',
    category: 'Categoría',
    allDestinations: 'Todos los destinos',
    allCategories: 'Todas las categorías',
    showingResults: (filtered: number, total: number) =>
      `Mostrando ${filtered} de ${total} tours`,
    noToursFoundTitle: 'No se encontraron tours',
    noToursFoundSubtitle: 'Prueba a cambiar los filtros o la búsqueda',
    clearAllFilters: 'Borrar todos los filtros',
    discountSuffix: 'DTO.',
    featured: 'Destacado',
    perPerson: 'por persona',
    viewDetails: 'Ver detalles',
  },
  ar: {
    heroTitle: 'استكشف جميع الجولات',
    heroSubtitle: (tourCount: number, destinationCount: number) =>
      `اكتشف ${tourCount} تجربة مختارة بعناية عبر ${destinationCount} وجهة. مغامرتك القادمة تبدأ من هنا!`,
    searchPlaceholder: 'ابحث عن الجولات بالاسم أو الوصف...',
    filters: 'الفلاتر',
    clearAll: 'مسح الكل',
    sortBy: 'ترتيب حسب:',
    newestFirst: 'الأحدث أولاً',
    priceLowToHigh: 'السعر: من الأقل إلى الأعلى',
    priceHighToLow: 'السعر: من الأعلى إلى الأقل',
    highestRated: 'الأعلى تقييماً',
    destination: 'الوجهة',
    category: 'الفئة',
    allDestinations: 'كل الوجهات',
    allCategories: 'كل الفئات',
    showingResults: (filtered: number, total: number) =>
      `عرض ${filtered} من أصل ${total} جولة`,
    noToursFoundTitle: 'لم يتم العثور على جولات',
    noToursFoundSubtitle: 'جرّب تعديل الفلاتر أو عبارة البحث',
    clearAllFilters: 'مسح جميع الفلاتر',
    discountSuffix: 'خصم',
    featured: 'مميز',
    perPerson: 'للشخص الواحد',
    viewDetails: 'عرض التفاصيل',
  },
};

const TourCard = ({ tour, copy, rtl }: { tour: TourWithDetails; copy: ToursPageCopy; rtl: boolean }) => {
  const { formatPrice } = useSettings();
  const displayedPrice = listingFromPrice(tour);
  const compareAt = listingCompareAtPrice(tour);
  const discountPercent = compareAt !== null && displayedPrice !== null
    ? Math.round(((compareAt - displayedPrice) / compareAt) * 100)
    : 0;

  return (
    // Plain markup: an entrance effect kept every card invisible until the page's scripts had run.
    <div className="transition-transform duration-300 sm:hover:-translate-y-2">
      <Link href={tourContentPath(tour)} className="group block bg-white rounded-2xl transition-all duration-300 overflow-hidden border border-slate-100">
        <div className="relative h-56 overflow-hidden">
          <Image
            src={tour.image || '/images/placeholder.png'}
            alt={`Image of ${tour.title}`}
            fill
            className="object-cover transition-transform duration-500 group-hover:scale-110"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent"></div>

          {/* Destination Badge */}
          {tour.destination?.name && (
            <div className={`absolute top-3 ${rtl ? 'right-3' : 'left-3'} bg-white/95 backdrop-blur-sm px-3 py-1.5 rounded-full flex items-center gap-1.5 shadow-lg`}>
              <MapPin className="w-3.5 h-3.5 text-red-600" />
              <span className="text-xs font-semibold text-slate-700">{tour.destination.name}</span>
            </div>
          )}

          {/* Discount Badge */}
          {discountPercent > 0 && (
            <div className={`absolute top-3 ${rtl ? 'left-3' : 'right-3'} rounded-full bg-red-600 px-3 py-1.5 text-white shadow-lg`}>
              <span className="text-xs font-bold">-{discountPercent}% {copy.discountSuffix}</span>
            </div>
          )}

          {/* Featured Badge */}
          {tour.isFeatured && (
            <div className={`absolute bottom-3 ${rtl ? 'right-3' : 'left-3'} flex items-center gap-1 rounded-full bg-slate-950/90 px-3 py-1.5 text-white shadow-lg backdrop-blur-sm`}>
              <Star className="w-3 h-3 fill-current" />
              <span className="text-xs font-bold">{copy.featured}</span>
            </div>
          )}
        </div>

        <div className="p-5">
          <h3 className="text-lg font-bold text-slate-900 group-hover:text-red-600 transition-colors mb-3 line-clamp-2 leading-snug min-h-[3.5rem]">
            {tour.title}
          </h3>

          <div className="space-y-2.5 mb-4">
            {/* Duration and Rating */}
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-1.5 text-slate-600">
                <Clock className="w-4 h-4 text-red-500" />
                <span className="font-medium">{tour.duration}</span>
              </div>
              {tourCardRating(tour) !== null && (
                <div className="flex items-center gap-1">
                  <Star className="w-4 h-4 text-yellow-400 fill-current" />
                  <span className="font-semibold text-slate-700">{tourCardRating(tour)}</span>
                  {tour.reviewCount && (
                    <span className="text-xs text-slate-500">({tour.reviewCount})</span>
                  )}
                </div>
              )}
            </div>

            {/* Category Tags */}
            {tour.categories && tour.categories.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tour.categories.slice(0, 2).map((cat, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-1 text-xs font-medium text-red-700">
                    <Tag className="w-3 h-3" />
                    {cat.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Price Section */}
          <div className="pt-4 border-t border-slate-100 flex justify-between items-end">
            <div>
              {listingCompareAtPrice(tour) !== null && (
                <div className="text-sm text-slate-400 line-through">
                  {formatPrice(listingCompareAtPrice(tour) ?? 0)}
                </div>
              )}
              <div className="flex items-baseline gap-1">
                <span className="text-2xl font-bold text-red-600">
                  <ListingPrice value={displayedPrice} formatPrice={formatPrice} fromClassName="text-xs font-medium text-slate-500" />
                </span>
                <span className="text-xs text-slate-500">{copy.perPerson}</span>
              </div>
            </div>
            <span className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors group-hover:bg-red-700">
              {copy.viewDetails}
            </span>
          </div>
        </div>
      </Link>
    </div>
  );
};

export default function ToursClientPage({ tours }: ToursClientPageProps) {
  const locale = useLocale();
  const rtl = locale.startsWith('ar');
  const copy = TOURS_PAGE_COPY[locale.slice(0, 2) as keyof typeof TOURS_PAGE_COPY] ?? TOURS_PAGE_COPY.en;
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDestination, setSelectedDestination] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'price-low' | 'price-high' | 'rating'>('newest');
  const [showFilters, setShowFilters] = useState(false);

  // Without one score that real reviews back, there is nothing to sort by.
  const hasRatings = useMemo(() => tours.some((tour) => tourCardRating(tour) !== null), [tours]);

  // Extract unique destinations and categories
  const destinations = useMemo(() => {
    const destSet = new Set<string>();
    tours.forEach(tour => {
      if (tour.destination?.name) destSet.add(tour.destination.name);
    });
    return Array.from(destSet).sort();
  }, [tours]);

  const categories = useMemo(() => {
    const catSet = new Set<string>();
    tours.forEach(tour => {
      if (tour.categories) {
        tour.categories.forEach(cat => catSet.add(cat.name));
      }
    });
    return Array.from(catSet).sort();
  }, [tours]);

  // Filter and sort tours
  const filteredTours = useMemo(() => {
    const filtered = tours.filter(tour => {
      const matchesSearch = tour.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                           tour.description?.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesDestination = selectedDestination === 'all' || tour.destination?.name === selectedDestination;
      const matchesCategory = selectedCategory === 'all' ||
                             tour.categories?.some(cat => cat.name === selectedCategory);

      return matchesSearch && matchesDestination && matchesCategory;
    });

    // Sort
    switch (sortBy) {
      case 'price-low':
        filtered.sort((a, b) => (listingFromPrice(a) ?? Number.POSITIVE_INFINITY) - (listingFromPrice(b) ?? Number.POSITIVE_INFINITY));
        break;
      case 'price-high':
        filtered.sort((a, b) => (listingFromPrice(b) ?? -1) - (listingFromPrice(a) ?? -1));
        break;
      case 'rating':
        filtered.sort((a, b) => (tourCardRating(b) ?? 0) - (tourCardRating(a) ?? 0));
        break;
      case 'newest':
      default:
        // Already sorted by createdAt in server
        break;
    }

    return filtered;
  }, [tours, searchQuery, selectedDestination, selectedCategory, sortBy]);

  const activeFiltersCount =
    (selectedDestination !== 'all' ? 1 : 0) +
    (selectedCategory !== 'all' ? 1 : 0);

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Hero Section */}
      <div className="bg-slate-950 px-4 py-16 text-white">
        <div className="container mx-auto max-w-7xl">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="text-center"
          >
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold mb-4">
              {copy.heroTitle}
            </h1>
            <p className="text-lg sm:text-xl text-slate-200 max-w-3xl mx-auto mb-8">
              {copy.heroSubtitle(tours.length, destinations.length)}
            </p>

            {/* Search Bar */}
            <div className="max-w-2xl mx-auto relative">
              <div className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <input
                  type="text"
                  placeholder={copy.searchPlaceholder}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-12 pr-12 py-4 rounded-2xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-4 focus:ring-white/20 shadow-2xl text-base"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Main Content */}
      <div className="container mx-auto max-w-7xl px-4 py-8 sm:py-12">
        {/* Filters Section */}
        <div className="mb-8">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setShowFilters(!showFilters)}
                className="flex items-center gap-2 bg-white px-4 py-2.5 rounded-xl shadow-sm border border-slate-200 hover:border-red-300 hover:shadow-md transition-all font-medium text-slate-700"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>{copy.filters}</span>
                {activeFiltersCount > 0 && (
                  <span className="bg-red-600 text-white text-xs font-bold px-2 py-0.5 rounded-full">
                    {activeFiltersCount}
                  </span>
                )}
              </button>

              {activeFiltersCount > 0 && (
                <button
                  onClick={() => {
                    setSelectedDestination('all');
                    setSelectedCategory('all');
                  }}
                  className="text-sm text-red-600 hover:text-red-700 font-medium"
                >
                  {copy.clearAll}
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <label className="text-sm font-medium text-slate-600 whitespace-nowrap">{copy.sortBy}</label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="flex-1 sm:flex-none bg-white px-4 py-2.5 rounded-xl shadow-sm border border-slate-200 focus:outline-none focus:ring-2 focus:ring-red-500 text-sm font-medium text-slate-700"
              >
                <option value="newest">{copy.newestFirst}</option>
                <option value="price-low">{copy.priceLowToHigh}</option>
                <option value="price-high">{copy.priceHighToLow}</option>
                {hasRatings && <option value="rating">{copy.highestRated}</option>}
              </select>
            </div>
          </div>

          {/* Expandable Filters */}
          <AnimatePresence>
            {showFilters && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.3 }}
                className="overflow-hidden"
              >
                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-6">
                  {/* Destination Filter */}
                  <div>
                    <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-3">
                      <MapPin className="w-4 h-4 text-red-600" />
                      {copy.destination}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => setSelectedDestination('all')}
                        className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                          selectedDestination === 'all'
                            ? 'bg-red-600 text-white shadow-md'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {copy.allDestinations}
                      </button>
                      {destinations.map(dest => (
                        <button
                          key={dest}
                          onClick={() => setSelectedDestination(dest)}
                          className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                            selectedDestination === dest
                              ? 'bg-red-600 text-white shadow-md'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {dest}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Category Filter */}
                  <div>
                    <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 mb-3">
                      <Tag className="w-4 h-4 text-red-600" />
                      {copy.category}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => setSelectedCategory('all')}
                        className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                          selectedCategory === 'all'
                            ? 'bg-red-600 text-white shadow-md'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {copy.allCategories}
                      </button>
                      {categories.map(cat => (
                        <button
                          key={cat}
                          onClick={() => setSelectedCategory(cat)}
                          className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                            selectedCategory === cat
                              ? 'bg-red-600 text-white shadow-md'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Results Count */}
        <div className="mb-6">
          <p className="text-slate-600 font-medium">
            {copy.showingResults(filteredTours.length, tours.length)}
          </p>
        </div>

        {/* Tours Grid */}
        {filteredTours.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {filteredTours.map((tour) => (
              <TourCard key={String(tour._id)} tour={tour} copy={copy} rtl={rtl} />
            ))}
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="text-center py-20 bg-white rounded-2xl shadow-sm border border-slate-200"
          >
            <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <Search className="w-10 h-10 text-slate-400" />
            </div>
            <h3 className="text-xl font-bold text-slate-900 mb-2">{copy.noToursFoundTitle}</h3>
            <p className="text-slate-500 mb-6">{copy.noToursFoundSubtitle}</p>
            <button
              onClick={() => {
                setSearchQuery('');
                setSelectedDestination('all');
                setSelectedCategory('all');
              }}
              className="bg-red-600 hover:bg-red-700 text-white px-6 py-3 rounded-lg font-semibold transition-colors"
            >
              {copy.clearAllFilters}
            </button>
          </motion.div>
        )}
      </div>
    </div>
  );
}
