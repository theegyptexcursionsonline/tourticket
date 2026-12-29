'use client';

import React, { useState, useEffect, useRef, useMemo, FC, useCallback } from 'react';
import {
  ChevronDown,
  Search,
  ShoppingCart,
  X,
  Landmark,
  Ticket,
  Star,
  Heart,
  Clock,
  Zap,
  Menu,
  User,
  LogOut,
  Calendar,
  Sparkles
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import Image from 'next/image';
import { Link } from '@/i18n/routing';
import { localePrefix } from '@/i18n/config';
import { useCart } from '@/hooks/useCart';
import { useAuth } from '@/contexts/AuthContext';
import CurrencyLanguageSwitcher from '@/components/shared/CurrencyLanguageSwitcher';
import ThemeToggle from '@/components/ThemeToggle';
import { Destination, Category, Tour } from '@/types';
import { useWishlist } from '@/contexts/WishlistContext';
import { useNavData } from '@/contexts/NavDataContext';
import { useLocale, useTranslations } from 'next-intl';
import type { SearchHit } from './componentTypes';
import { contentPath, localizedTourContentPath } from '@/lib/content/contentUrl';
import { safeLocalStorage } from '@/lib/browserStorage';
import { useRouter } from 'next/navigation';
import { askHostedAISearch } from '@/lib/hostedAISearch';

type AuthUser = NonNullable<ReturnType<typeof useAuth>['user']>;

// =================================================================
// --- HELPER HOOKS & DATA ---
// =================================================================
const useRecentSearches = (storageKey = 'recentTravelSearches') => {
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    try {
      const storedItems = safeLocalStorage.getItem(storageKey);
      if (storedItems) {
        const parsedItems = JSON.parse(storedItems);
        queueMicrotask(() => {
          if (active) setRecentSearches(parsedItems);
        });
      }
    } catch (error) {
      console.error('Failed to load recent searches', error);
    }

    return () => {
      active = false;
    };
  }, [storageKey]);

  const addSearchTerm = (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    setRecentSearches(prev => {
      const newSearches = [trimmed, ...prev.filter(s => s.toLowerCase() !== trimmed.toLowerCase())].slice(0, 5);
      try {
        safeLocalStorage.setItem(storageKey, JSON.stringify(newSearches));
      } catch (error) {
        console.error('Failed to save recent searches', error);
      }
      return newSearches;
    });
  };

  const removeSearchTerm = (term: string) => {
    setRecentSearches(prev => {
      const newSearches = prev.filter(s => s.toLowerCase() !== term.toLowerCase());
      try {
        safeLocalStorage.setItem(storageKey, JSON.stringify(newSearches));
      } catch (error) {
        console.error('Failed to save recent searches', error);
      }
      return newSearches;
    });
  };

  return { recentSearches, addSearchTerm, removeSearchTerm };
};

// Same Egypt search shortcuts as the main header (the old list named another city).
const usePopularSearches = () => useMemo(() => ['Pyramids of Giza', 'Nile Cruise', 'Luxor Temple', 'Desert Safari', 'Cairo Tours', 'Red Sea Diving'], []);


function useOnClickOutside(ref: React.RefObject<HTMLElement | null>, handler: (event: MouseEvent | TouchEvent) => void) {
  useEffect(() => {
    const listener = (event: MouseEvent | TouchEvent) => {
      if (!ref.current || ref.current.contains(event.target as Node)) return;
      handler(event);
    };

    document.addEventListener('mousedown', listener);
    document.addEventListener('touchstart', listener);

    return () => {
      document.removeEventListener('mousedown', listener);
      document.removeEventListener('touchstart', listener);
    };
  }, [ref, handler]);
}

/** Hide header when scrolling down */
function useScrollDirection() {
  const [isVisible, setIsVisible] = useState(true);
  const [scrollY, setScrollY] = useState(0);
  useEffect(() => {
    let lastScrollY = typeof window !== 'undefined' ? window.pageYOffset : 0;
    const updateScroll = () => {
      const currentScrollY = window.pageYOffset;
      setIsVisible(lastScrollY > currentScrollY || currentScrollY < 100);
      setScrollY(currentScrollY);
      lastScrollY = currentScrollY;
    };
    window.addEventListener('scroll', updateScroll, { passive: true });
    return () => window.removeEventListener('scroll', updateScroll);
  }, []);
  return { scrollY, isVisible };
}


// =================================================================
// --- SUB-COMPONENTS ---
// =================================================================
const SearchSuggestion: FC<{
  term: string;
  icon: React.ElementType;
  onSelect: (term: string) => void;
  onRemove?: (term: string) => void;
}> = React.memo(({ term, icon: Icon, onSelect, onRemove }) => {
  const t = useTranslations();
  return (
    <div className="group relative">
      <button
        onClick={() => onSelect(term)}
        className="flex items-center gap-3 pl-4 pr-5 py-2 bg-slate-100 text-slate-700 rounded-full transition-all hover:bg-slate-200 hover:shadow-md group-hover:pr-10"
      >
        <Icon className="h-5 w-5 text-slate-500 group-hover:text-red-500 transition-colors" />
        <span className="font-medium">{term}</span>
      </button>
      {onRemove && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRemove(term);
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-500 opacity-0 group-hover:opacity-100 hover:bg-slate-300"
          aria-label={t('common.remove', { name: term })}
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
});

SearchSuggestion.displayName = 'SearchSuggestion';

// =================================================================
// --- SEARCH RESULT COMPONENTS ---
// =================================================================
function TourHits({ hits, onHitClick, limit = 5 }: { hits: SearchHit[]; onHitClick?: () => void; limit?: number }) {
  const locale = useLocale();
  const t = useTranslations();
  const limitedHits = hits.slice(0, limit);

  if (limitedHits.length === 0) return null;

  return (
    <div>
      <div className="px-5 py-2.5 bg-gradient-to-r from-blue-50 to-indigo-50 border-b border-blue-100/50">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-full bg-blue-500 flex items-center justify-center">
            <Landmark className="w-3 h-3 text-white" />
          </div>
          <span className="text-xs font-bold text-blue-900 uppercase tracking-wider">
            {t('search.tours')} ({hits.length})
          </span>
        </div>
      </div>
      {limitedHits.map((hit) => (
        <a
          key={hit.objectID || hit._id}
          href={localizedTourContentPath({ ...hit, slug: hit.slug || hit.objectID || hit._id }, locale)}
          onClick={onHitClick}
          className="block px-5 py-3.5 hover:bg-gradient-to-r hover:from-blue-50/50 hover:to-transparent transition-all duration-200 border-b border-gray-100/50 last:border-0 group"
        >
          <div className="flex items-center gap-3">
            <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-xl flex-shrink-0 overflow-hidden border border-slate-200 bg-slate-50 shadow-sm group-hover:shadow-md transition-shadow duration-200">
              {(hit.image || hit.images?.[0] || hit.primaryImage) ? (
                <Image
                  src={hit.image || hit.images?.[0] || hit.primaryImage || ''}
                  alt={hit.title || 'Tour'}
                  fill
                  unoptimized
                  sizes="64px"
                  className="object-cover"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Landmark className="w-7 h-7 text-blue-500" />
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-gray-900 text-sm truncate group-hover:text-blue-600 transition-colors">
                {hit.title || 'Untitled Tour'}
              </div>
              <div className="text-xs text-gray-500 flex items-center gap-2 mt-1">
                {hit.location && (
                  <span className="flex items-center gap-1">
                    <Landmark className="w-3 h-3" />
                    {hit.location}
                  </span>
                )}
                {hit.duration && (
                  <>
                    <span className="text-gray-300">•</span>
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {hit.duration}
                    </span>
                  </>
                )}
                {(hit.price || hit.discountPrice) && (
                  <>
                    <span className="text-gray-300">•</span>
                    <span className="font-bold text-blue-600">
                      ${hit.discountPrice || hit.price}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        </a>
      ))}
    </div>
  );
}

const TourResultSkeleton = () => (
  <div className="flex animate-pulse items-center gap-3 px-5 py-3.5">
    <div className="h-16 w-16 flex-none rounded-xl bg-slate-200" />
    <div className="min-w-0 flex-1">
      <div className="mb-2 h-4 w-2/3 rounded bg-slate-200" />
      <div className="h-3 w-2/5 rounded bg-slate-100" />
    </div>
  </div>
);

// Mobile Inline Search Component
const MobileInlineSearch: FC<{ isOpen: boolean; onClose: () => void }> = React.memo(({ isOpen, onClose }) => {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useOnClickOutside(containerRef, onClose);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    const query = searchQuery.trim();
    if (query.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(async () => {
      setIsSearching(true);
      try {
        const response = await fetch(`/api/search/live?q=${encodeURIComponent(query)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const payload = await response.json();
        setSearchResults(response.ok && payload.success && Array.isArray(payload.data) ? payload.data : []);
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error('Header search failed', error);
          setSearchResults([]);
        }
      } finally {
        if (!controller.signal.aborted) setIsSearching(false);
      }
    }, 220);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [searchQuery]);

  // The instant results only match catalogue titles, so a question or Arabic
  // text ended at "No matching tours" with nowhere to go. Enter, and the
  // button in that empty state, hand the words to the AI trip search.
  const handleAskAI = () => {
    const question = searchQuery.trim();
    if (question.length < 2) return;
    onClose();
    setSearchQuery('');
    setSearchResults([]);
    askHostedAISearch({ query: question, locale }, (href) => router.push(href));
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -20 }}
        transition={{ duration: 0.2 }}
        className="pointer-events-none fixed top-16 left-0 right-0 z-50 px-3 md:top-20"
      >
        <div
          ref={containerRef}
          className="pointer-events-auto max-w-4xl mx-auto rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl shadow-slate-900/15 md:p-4"
        >
          <div className="relative">
            <motion.div
              whileHover={{ y: -2, scale: 1.01 }}
              whileTap={{ scale: 0.99 }}
              transition={{ duration: 0.2 }}
              className="relative"
            >
              <div className="relative rounded-xl border border-slate-300 bg-white shadow-sm transition-colors duration-200 focus-within:border-blue-500 focus-within:ring-4 focus-within:ring-blue-100">
                <div className="relative">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      const value = e.target.value;
                      setSearchQuery(value);
                      if (value.trim().length < 2) {
                        setSearchResults([]);
                        setIsSearching(false);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                      e.preventDefault();
                      handleAskAI();
                    }}
                    enterKeyHint="search"
                    placeholder={t('search.searchToursInEgypt')}
                    className="w-full rounded-xl bg-transparent py-3.5 pl-12 pr-14 text-base font-medium text-slate-900 outline-none placeholder:text-slate-400"
                    autoFocus
                  />

                  {/* Left Icon */}
                  <div className="absolute left-4 top-1/2 transform -translate-y-1/2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600">
                      <Search className="w-4 h-4 text-white" />
                    </div>
                  </div>

                  {/* Right Close Button */}
                  <button
                    onClick={onClose}
                    className="absolute right-4 top-1/2 transform -translate-y-1/2 p-2 hover:bg-gray-100 rounded-full transition-colors"
                    aria-label={t('header.closeSearch')}
                  >
                    <X className="w-5 h-5 text-gray-400" />
                  </button>
                </div>
              </div>
            </motion.div>

            {/* Results Dropdown */}
            <AnimatePresence>
              {searchQuery.trim().length >= 2 && (
                <motion.div
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.2 }}
                  className="absolute left-0 right-0 top-full mt-2 max-h-[min(62vh,32rem)] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/15"
                >
                  {isSearching ? (
                    <div className="space-y-3 p-4" aria-label={t('search.searching')}>
                      {[0, 1, 2].map((item) => <TourResultSkeleton key={item} />)}
                    </div>
                  ) : searchResults.length > 0 ? (
                    <TourHits hits={searchResults} onHitClick={onClose} limit={10} />
                  ) : (
                    <div className="px-6 py-8 text-center">
                      <p className="font-semibold text-slate-800">{t('search.noMatchingTours')}</p>
                      <p className="mt-1 text-sm text-slate-500">{t('search.tryDestination')}</p>
                      <button
                        type="button"
                        onClick={handleAskAI}
                        className="mt-4 inline-flex items-center gap-2 rounded-full bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
                      >
                        <Sparkles className="h-4 w-4" aria-hidden />
                        {t('search.askAISearch')}
                      </button>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Trending when empty */}
            {!searchQuery && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="mt-4"
              >
                <div className="flex items-center gap-2 mb-3">
                  <Zap className="w-4 h-4 text-blue-500" />
                  <span className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                    {t('search.trendingTours')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {['Pyramids', 'Nile Cruise', 'Luxor', 'Desert Safari', 'Cairo Tours'].map((trend) => (
                    <button
                      key={trend}
                      onClick={() => setSearchQuery(trend)}
                      className="px-4 py-2 bg-white border border-gray-200 rounded-full text-xs font-medium text-gray-700 hover:bg-gradient-to-r hover:from-blue-50 hover:to-purple-50 hover:border-blue-200 hover:text-blue-700 transition-all duration-200"
                    >
                      {trend}
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
});
MobileInlineSearch.displayName = 'MobileInlineSearch';

// Old SearchModal component removed - now using MobileInlineSearch
export const SearchModalLegacy: FC<{ onClose: () => void; onSearch: (term: string) => void }> = ({ onClose, onSearch }) => {
  const locale = useLocale();
  const t = useTranslations();
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<Tour[]>([]);
  const [loading, setLoading] = useState(false);
  const popularSearches = usePopularSearches();
  const { recentSearches, removeSearchTerm } = useRecentSearches();
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fetchSearch = async () => {
      if (searchTerm.trim().length > 2) {
        setLoading(true);
        try {
          const res = await fetch(`/api/search/live?q=${encodeURIComponent(searchTerm)}`);
          const data = await res.json();
          if (data.success) setSearchResults(data.data);
        } catch (error) {
          console.error('Search live fetch failed', error);
        } finally {
          setLoading(false);
        }
      } else {
        setSearchResults([]);
      }
    };

    const debounce = setTimeout(() => {
      fetchSearch();
    }, 300);

    return () => clearTimeout(debounce);
  }, [searchTerm]);

  const handleSearchSubmit = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      if (searchTerm.trim()) {
        window.location.href = `${localePrefix(document.documentElement.lang)}/search?q=${encodeURIComponent(searchTerm)}`;
        onSearch(searchTerm);
        setSearchTerm('');
        onClose();
      }
    },
    [searchTerm, onSearch, onClose]
  );

  const handlePopularSearch = useCallback(
    (term: string) => {
      window.location.href = `${localePrefix(document.documentElement.lang)}/search?q=${encodeURIComponent(term)}`;
      onSearch(term);
      onClose();
    },
    [onSearch, onClose]
  );

  const handleRecentSearch = useCallback(
    (term: string) => {
      window.location.href = `${localePrefix(document.documentElement.lang)}/search?q=${encodeURIComponent(term)}`;
      onSearch(term);
      onClose();
    },
    [onSearch, onClose]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'auto';
    };
  }, [onClose]);

  useOnClickOutside(modalRef, onClose);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-[9999] bg-white/80 backdrop-blur-lg flex items-start justify-center p-4 sm:p-6 lg:p-8"
      role="dialog"
      aria-modal="true"
    >
      <motion.div
        ref={modalRef}
        initial={{ y: -30, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: -30, opacity: 0 }}
        transition={{ duration: 0.3, ease: 'easeInOut' }}
        className="relative w-full max-w-5xl bg-white shadow-2xl rounded-lg p-6 sm:p-8 mt-16"
      >
        <button onClick={onClose} className="absolute top-4 right-4 p-2 rounded-full text-slate-500 hover:bg-slate-100" aria-label={t('header.closeSearch')}>
          <X size={28} />
        </button>

        <form onSubmit={handleSearchSubmit} className="mb-8">
          <div className="relative">
            <Search className="absolute left-0 top-1/2 -translate-y-1/2 h-7 w-7 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('search.whatAreYouLookingFor')}
              autoFocus
              className="w-full text-xl sm:text-2xl pl-10 pr-6 py-4 bg-transparent border-b-2 border-slate-200 focus:outline-none focus:border-red-500"
            />
          </div>
        </form>

        {loading && (
          <div className="mb-8">
            <h3 className="text-slate-500 font-bold text-base tracking-wider uppercase mb-4">{t('search.searching')}</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[...Array(3)].map((_, i) => (
                <TourResultSkeleton key={i} />
              ))}
            </div>
          </div>
        )}

        {!loading && searchResults.length > 0 && (
          <div className="mb-8">
            <h3 className="text-slate-500 font-bold text-base tracking-wider uppercase mb-4">{t('search.tours')}</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {searchResults.map((tour) => (
                <a key={tour._id} href={localizedTourContentPath(tour, locale)} className="group block bg-white rounded-lg shadow-md overflow-hidden transition-shadow hover:shadow-xl">
                  <div className="aspect-w-16 aspect-h-9 w-full overflow-hidden relative">
                    <Image src={tour.image} alt={tour.title} fill sizes="(max-width: 768px) 50vw, 33vw" className="object-cover transition-transform duration-300 group-hover:scale-110" />
                  </div>
                  <div className="p-4">
                    <h4 className="font-bold text-gray-900 group-hover:text-red-500 truncate">{tour.title}</h4>
                    <p className="text-sm text-gray-500">{typeof tour.destination === 'object' ? tour.destination.name : ''}</p>
                  </div>
                </a>
              ))}
            </div>
          </div>
        )}

        {!loading && searchTerm.length > 2 && searchResults.length === 0 && (
          <div className="text-center py-8 text-slate-500">
            <p>{t('search.noResults', { query: searchTerm })}</p>
          </div>
        )}

        <div className="space-y-8">
          <div>
            <h3 className="text-slate-500 font-bold text-base tracking-wider uppercase mb-4">{t('search.mostPopular')}</h3>
            <div className="flex flex-wrap gap-3">
              {popularSearches.map((item) => (
                <SearchSuggestion key={item} term={item} icon={Zap} onSelect={handlePopularSearch} />
              ))}
            </div>
          </div>

          {recentSearches.length > 0 && (
            <div>
              <h3 className="text-slate-500 font-bold text-base tracking-wider uppercase mb-4">{t('search.recentSearches')}</h3>
              <div className="flex flex-wrap gap-3">
                {recentSearches.map((item) => (
                  <SearchSuggestion key={item} term={item} icon={Clock} onSelect={handleRecentSearch} onRemove={removeSearchTerm} />
                ))}
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

// =================================================================
// --- MEGA MENU ---
// =================================================================
const MegaMenu: FC<{ isOpen: boolean; onClose: () => void; destinations: Destination[]; categories: Category[] }> = React.memo(({ isOpen, onClose, destinations, categories }) => {
  const t = useTranslations();
  const menuRef = useRef<HTMLDivElement>(null);
  useOnClickOutside(menuRef, onClose);

  const activityIcons: { [key: string]: React.ElementType } = {
    attractions: Landmark,
    museums: Landmark,
    'canal-cruises': Ticket,
    'city-passes': Ticket,
    'hop-on-hop-off': Ticket,
    'bike-tours': Ticket,
    'day-trips': Star,
    'combi-tickets': Star,
    'food-tours': Star
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          ref={menuRef}
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          transition={{ duration: 0.3, ease: 'easeInOut' }}
          className="absolute top-full left-0 right-0 bg-white shadow-2xl z-20 text-black border-t"
          onMouseLeave={onClose} // close when mouse leaves entire mega menu area
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-8">
              <div className="md:col-span-2">
                <h3 className="text-sm font-bold uppercase tracking-wider text-gray-500 mb-4">{t('header.destinations')}</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {destinations.slice(0, 6).map((dest) => (
                    <Link key={dest._id} href={contentPath('destination', dest.slug, dest.urlType, null, dest.parentPage?.slug)} className="group block">
                      <div className="aspect-square w-full rounded-lg overflow-hidden relative bg-slate-200">
                        <Image src={dest.image} alt={dest.name} fill sizes="(max-width: 768px) 50vw, 33vw" className="object-cover transition-transform duration-300 group-hover:scale-110" />
                        <div className="absolute inset-0 bg-black/20 group-hover:bg-black/40 transition-colors" />
                      </div>
                      <h4 className="mt-2 font-bold text-gray-900 group-hover:text-red-500">{dest.name.toUpperCase()}</h4>
                      <p className="text-xs text-gray-500">{dest.country || ''}</p>
                    </Link>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-gray-500 mb-4">{t('header.activities')}</h3>
                <ul className="space-y-3">
                  {categories.slice(0, 9).map((activity) => {
                    const Icon = activityIcons[activity.slug] || Ticket;
                    return (
                      <li key={activity._id}>
                        <Link href={contentPath('category', activity.slug, activity.urlType, null, activity.parentPage?.slug)} className="flex items-center gap-3 text-gray-700 hover:text-red-500 group">
                          <Icon size={20} className="text-gray-400 group-hover:text-red-500" />
                          <span className="font-semibold">{activity.name}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="bg-gray-50 rounded-lg p-6 flex flex-col justify-center items-center text-center">
                <Star size={32} className="text-yellow-500 mb-2" />
                <h3 className="font-bold text-lg text-gray-800">{t('header.specialOffers')}</h3>
                <p className="text-sm text-gray-600 my-2">{t('offers.save')}</p>
                <Link href="/search" className="mt-2 bg-red-500 text-white font-bold py-2 px-4 rounded-full hover:bg-red-600 text-sm">{t('header.deals')}</Link>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
MegaMenu.displayName = 'MegaMenu';

// =================================================================
// --- USER MENU ---
// =================================================================
const UserMenu: FC<{ user: AuthUser; onLogout: () => void }> = ({ user, onLogout }) => {
  const t = useTranslations();
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useOnClickOutside(menuRef, () => setIsOpen(false));

  return (
    <div className="relative" ref={menuRef}>
      <button onClick={() => setIsOpen(!isOpen)} className="flex items-center gap-2 p-2 rounded-full hover:bg-slate-100 transition-colors">
        {user.picture ? (
          <Image src={user.picture} alt={user.name} width={32} height={32} className="rounded-full" />
        ) : (
          <div className="w-8 h-8 bg-slate-200 rounded-full flex items-center justify-center">
            <User size={16} className="text-slate-600" />
          </div>
        )}
        <ChevronDown size={16} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} className="absolute right-0 top-full mt-2 w-64 bg-white rounded-lg shadow-lg border py-2 z-50">
            <div className="px-4 py-3 border-b">
              <p className="font-medium text-slate-900">{user.name}</p>
              <p className="text-sm text-slate-500">{user.email}</p>
            </div>

            <div className="py-2">
              <Link href="/user/profile" className="flex items-center gap-3 px-4 py-2 text-slate-700 hover:bg-slate-50 transition-colors"><User size={16} /><span>{t('header.myProfile')}</span></Link>
              <Link href="/user/bookings" className="flex items-center gap-3 px-4 py-2 text-slate-700 hover:bg-slate-50 transition-colors"><Calendar size={16} /><span>{t('header.myBookings')}</span></Link>
              <Link href="/user/favorites" className="flex items-center gap-3 px-4 py-2 text-slate-700 hover:bg-slate-50 transition-colors"><Heart size={16} /><span>{t('header.favorites')}</span></Link>
            </div>

            <div className="border-t py-2">
              <button onClick={onLogout} className="flex items-center gap-3 px-4 py-2 text-red-600 hover:bg-red-50 transition-colors w-full text-left">
                <LogOut size={16} />
                <span>{t('header.signOut')}</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

// =================================================================
// --- MOBILE MENU ---
// =================================================================
const MobileMenu: FC<{
  isOpen: boolean;
  onClose: () => void;
  onOpenSearch: () => void;
  destinations: Destination[];
  categories: Category[];
}> = React.memo(({ isOpen, onClose, onOpenSearch, destinations, categories }) => {
  const t = useTranslations();
  const menuRef = useRef<HTMLDivElement>(null);
  const { user, logout } = useAuth();

  useOnClickOutside(menuRef, onClose);

  useEffect(() => {
    document.body.style.overflow = isOpen ? 'hidden' : 'auto';
    return () => {
      document.body.style.overflow = 'auto';
    };
  }, [isOpen]);

  const activityIcons: { [key: string]: React.ElementType } = {
    attractions: Landmark,
    museums: Landmark,
    'canal-cruises': Ticket,
    'city-passes': Ticket,
    'hop-on-hop-off': Ticket,
    'bike-tours': Ticket,
    'day-trips': Star,
    'combi-tickets': Star,
    'food-tours': Star
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div className="fixed inset-0 z-[9999] md:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/50" onClick={onClose} />
          <motion.div
            ref={menuRef}
            className="absolute top-0 left-0 h-full w-full max-w-sm bg-white shadow-2xl"
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
          >
            <div className="flex flex-col h-full">
              <div className="flex items-center justify-between p-6 border-b">
                <Image src="/EEO-logo.png" alt="Egypt Excursions Online" width={160} height={40} className="h-10 w-auto object-contain" />
                <button onClick={onClose} className="p-2 rounded-full text-slate-500 hover:bg-slate-100">
                  <X size={24} />
                </button>
              </div>

              {user ? (
                <div className="p-6 border-b">
                  <div className="flex items-center gap-3 mb-4">
                    {user.picture ? (
                      <Image src={user.picture} alt={user.name} width={40} height={40} className="rounded-full" />
                    ) : (
                      <div className="w-10 h-10 bg-slate-200 rounded-full flex items-center justify-center">
                        <User size={20} className="text-slate-600" />
                      </div>
                    )}
                    <div>
                      <p className="font-medium text-slate-900">{user.name}</p>
                      <p className="text-sm text-slate-500">{user.email}</p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Link href="/user/profile" className="block py-2 text-slate-700 hover:text-red-500" onClick={onClose}>{t('header.myProfile')}</Link>
                    <Link href="/user/bookings" className="block py-2 text-slate-700 hover:text-red-500" onClick={onClose}>{t('header.myBookings')}</Link>
                    <button onClick={() => { logout(); onClose(); }} className="block py-2 text-red-600 hover:text-red-700 w-full text-start">{t('header.signOut')}</button>
                  </div>
                </div>
              ) : (
                <div className="p-6 border-b">
                  <div className="space-y-3">
                    <Link href="/login" className="block w-full bg-red-600 text-white text-center py-3 rounded-lg hover:bg-red-700 transition-colors">{t('header.login')}</Link>
                    <Link href="/signup" className="block w-full border border-red-600 text-red-600 text-center py-3 rounded-lg hover:bg-red-50 transition-colors">{t('header.signup')}</Link>
                  </div>
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                <button onClick={() => { onOpenSearch(); onClose(); }} className="w-full flex items-center gap-3 p-4 bg-slate-100 rounded-lg text-left">
                  <Search size={20} className="text-slate-500" />
                  <span className="text-slate-700">{t('header.searchToursTickets')}</span>
                </button>

                <div>
                  <h3 className="font-bold text-lg text-slate-800 mb-4">{t('header.destinations')}</h3>
                  <div className="space-y-2">
                    {destinations.map((dest) => (
                      <Link key={dest._id} href={contentPath('destination', dest.slug, dest.urlType, null, dest.parentPage?.slug)} className="block py-2 text-slate-700 hover:text-red-500" onClick={onClose}>
                        {dest.name}
                      </Link>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="font-bold text-lg text-slate-800 mb-4">{t('header.activities')}</h3>
                  <div className="space-y-2">
                    {categories.map((activity) => {
                      const Icon = activityIcons[activity.slug] || Ticket;
                      return (
                        <Link key={activity._id} href={contentPath('category', activity.slug, activity.urlType, null, activity.parentPage?.slug)} className="flex items-center gap-3 py-2 text-slate-700 hover:text-red-500" onClick={onClose}>
                          <Icon size={16} />
                          <span>{activity.name}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between px-6 pt-5">
                <span className="font-semibold text-slate-700">{t('header.appearance')}</span>
                <ThemeToggle />
              </div>
              <div className="p-6 border-t">
                <CurrencyLanguageSwitcher variant="footer" />
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
MobileMenu.displayName = 'MobileMenu';

// =================================================================
// --- HEADER SEARCH BAR (desktop) ---
// =================================================================
const HeaderSearchBar: FC<{ onFocus: () => void; isTransparent: boolean }> = React.memo(({ onFocus, isTransparent }) => {
  const t = useTranslations();
  const currentSuggestion = t('search.placeholder');
  const borderColor = isTransparent ? 'border-transparent' : 'border-slate-200';
  return (
    <div className="hidden lg:block min-w-0 flex-1 max-w-2xl mx-4 xl:mx-8 transition-colors duration-500">
      <div className="relative">
        <Search className={`absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 pointer-events-none transition-colors duration-500 ${isTransparent ? 'text-white' : 'text-slate-400'}`} />
        <button onClick={onFocus} className={`w-full text-left pl-12 pr-6 py-3 text-sm bg-white border-2 rounded-full shadow-sm hover:border-red-300 transition-colors ${borderColor}`}>
          <span className="block truncate text-slate-500">{currentSuggestion}</span>
        </button>
      </div>
    </div>
  );
});
HeaderSearchBar.displayName = 'HeaderSearchBar';

// =================================================================
// --- MAIN HEADER COMPONENT (EXPORTED) ---
// =================================================================
export default function Header2({ startSolid = false }: { startSolid?: boolean }) {
  const t = useTranslations();
  const [isMegaMenuOpen, setMegaMenuOpen] = useState(false);
  const [isMobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isMobileSearchOpen, setMobileSearchOpen] = useState(false);

  const { destinations, categories } = useNavData();

  const { openCart, totalItems } = useCart();
  const { user, logout } = useAuth();
  const { openWishlistSidebar, wishlist } = useWishlist();

  const { scrollY, isVisible } = useScrollDirection();

  const isScrolled = scrollY > 100;
  const isTransparent = !startSolid && scrollY < 100;
  // handlers
  const handleMegaMenuToggle = useCallback(() => setMegaMenuOpen(prev => !prev), []);
  const handleMobileSearchOpen = useCallback(() => setMobileSearchOpen(true), []);
  const handleMobileSearchClose = useCallback(() => setMobileSearchOpen(false), []);
  const handleMobileMenuOpen = useCallback(() => setMobileMenuOpen(true), []);
  const handleMobileMenuClose = useCallback(() => setMobileMenuOpen(false), []);

  const headerBg = 'bg-white shadow-lg';
  const headerText = 'text-gray-800';
  const linkHoverColor = 'hover:text-red-500';

  return (
    <>
      <header className={`fixed top-0 left-0 right-0 z-40 transition-all duration-300 ease-in-out ${isVisible ? 'translate-y-0' : '-translate-y-full'} ${headerBg} ${headerText}`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 md:h-20">
            <div className="flex items-center gap-4 md:shrink-0 lg:gap-8">
              <Link href="/" className="flex items-center h-full">
                <Image src="/EEO-logo.png" alt="Egypt Excursions Online" width={240} height={64} className="h-12 md:h-14 lg:h-16 w-auto object-contain transition-colors duration-300" />
              </Link>

              <nav className="hidden md:flex items-center relative">
                <button
                  onClick={handleMegaMenuToggle}
                  onMouseEnter={() => setMegaMenuOpen(true)} // open on hover
                  className={`${headerText} ${linkHoverColor} flex items-center gap-1 font-semibold group text-sm lg:text-base`}
                >
                  <span>{t('header.explore')}</span>
                  <motion.div animate={{ rotate: isMegaMenuOpen ? 180 : 0 }} transition={{ duration: 0.3 }}>
                    <ChevronDown size={20} />
                  </motion.div>
                </button>
              </nav>
            </div>

            {/* Show search only when scrolled (keeps header clean on hero) */}
            {isScrolled && <HeaderSearchBar onFocus={handleMobileSearchOpen} isTransparent={isTransparent} />}

            <div className="flex items-center gap-3 md:shrink-0 md:gap-2 lg:gap-3 xl:gap-5">
              <CurrencyLanguageSwitcher variant="header" headerLinkClasses={`${headerText} ${linkHoverColor}`} isTransparent={isTransparent} />

              <ThemeToggle className="hidden md:inline-flex" />

              <button onClick={openWishlistSidebar} className="relative group p-2" aria-label={t('header.wishlist')}>
                <Heart size={24} className={`${headerText} ${linkHoverColor}`} />
                {wishlist?.length > 0 && (
                  <span className="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] rounded-full h-5 w-5 flex items-center justify-center font-bold border-2 border-white">
                    {wishlist.length}
                  </span>
                )}
              </button>

              <button onClick={openCart} className="relative group p-2" aria-label={t('header.openCart')}>
                <ShoppingCart size={24} className={`${headerText} ${linkHoverColor}`} />
                {totalItems > 0 && (
                  <span className="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] rounded-full h-5 w-5 flex items-center justify-center font-bold border-2 border-white">
                    {totalItems}
                  </span>
                )}
              </button>

              <button onClick={handleMobileSearchOpen} className={`${headerText} ${linkHoverColor} lg:hidden group p-2`} aria-label={t('header.openSearch')}>
                <Search size={22} className="group-hover:text-red-500" />
              </button>

              {user ? (
                <UserMenu user={user} onLogout={logout} />
              ) : (
                <div className="hidden md:flex items-center gap-3">
                  <Link href="/login" className={`${headerText} ${linkHoverColor} font-semibold text-sm`}>{t('header.login')}</Link>
                  <Link href="/signup" className="bg-red-600 text-white px-4 py-2 rounded-full font-semibold text-sm hover:bg-red-700 transition-colors">{t('header.signup')}</Link>
                </div>
              )}

              <button onClick={handleMobileMenuOpen} className="md:hidden p-2" aria-label={t('header.openMenu')}>
                <Menu size={24} className={`${headerText} ${linkHoverColor}`} />
              </button>
            </div>
          </div>
        </div>

        {/* Mega menu is rendered here so it sits below header content */}
        <MegaMenu
          isOpen={isMegaMenuOpen}
          onClose={() => setMegaMenuOpen(false)}
          destinations={destinations}
          categories={categories}
        />
      </header>

      {/* Mobile menu */}
      <MobileMenu
        isOpen={isMobileMenuOpen}
        onClose={handleMobileMenuClose}
        onOpenSearch={handleMobileSearchOpen}
        destinations={destinations}
        categories={categories}
      />

      {/* Mobile Inline Search */}
      <MobileInlineSearch
        isOpen={isMobileSearchOpen}
        onClose={handleMobileSearchClose}
      />

      {/* Auth modal */}
    </>
  );
}
