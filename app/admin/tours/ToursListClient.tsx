'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSettings } from '@/hooks/useSettings';
import { useSearchParams } from 'next/navigation';
import {
  Search,
  Grid,
  List,
  Filter,
  ArrowUpDown,
  Eye,
  Calendar,
  MapPin,
  Star,
  Euro,
  DollarSign,
  ChevronLeft,
  ChevronRight,
  FileText,
  CheckCircle,
  Edit3,
  Archive,
  ChevronDown,
} from 'lucide-react';
import Image from 'next/image';
import type { LucideIcon } from 'lucide-react';
import { TourActions } from './TourActions';
import Link from 'next/link';
import { contentPath } from '@/lib/content/contentUrl';
import { storefrontPreviewUrl } from '@/lib/admin/storefrontPreviewUrl';
import { matchesTourAdminSearch } from '@/lib/admin/tourOptionIdentifiers';

type CategoryRef = { name?: string; title?: string } | null;

type TourType = {
  _id: string;
  title?: string;
  name?: string;
  slug?: string;
  urlType?: string;
  image?: string;
  images?: string[];
  destination?: { name?: string } | null;
  // Tour.category is an array of Category refs in the schema; older docs may
  // still hold a single ref, so accept both shapes.
  category?: CategoryRef | CategoryRef[];
  price?: number;
  discountPrice?: number;
  duration?: string | number;
  createdAt?: string;
  updatedAt?: string;
  isPublished?: boolean;
  isFeatured?: boolean;
  archivedAt?: string | null;
  createdBy?: { id?: string; name?: string; email?: string } | null;
  updatedBy?: { id?: string; name?: string; email?: string } | null;
  optionIds?: string[];
};

const editorLabel = (tour: TourType) =>
  tour.updatedBy?.name || tour.updatedBy?.email || tour.createdBy?.name || tour.createdBy?.email || '';

// Archived is derived, not stored as a status: adding an enum would have meant
// migrating every tour and rewriting each isPublished query.
const isArchived = (tour: TourType) => Boolean(tour.archivedAt);

export function getCategoryList(t: TourType): string[] {
  const cats = Array.isArray(t.category) ? t.category : t.category ? [t.category] : [];
  return cats.map((c) => c?.name || c?.title).filter(Boolean) as string[];
}

function getCategoryNames(t: TourType): string {
  return getCategoryList(t).join(', ');
}

export function CategoryCell({ tour }: { tour: TourType }) {
  const names = getCategoryList(tour);
  if (names.length === 0) {
    return <span className="text-sm font-medium text-slate-700">N/A</span>;
  }
  if (names.length === 1) {
    return (
      <span className="inline-block max-w-full break-words rounded-lg bg-slate-100 px-2.5 py-1 text-sm font-medium leading-5 text-slate-700">
        {names[0]}
      </span>
    );
  }

  return (
    <details className="group max-w-full" title={names.join(', ')}>
      <summary
        aria-label={`Show ${names.length} selected categories`}
        className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-lg bg-indigo-50 px-2.5 py-1 text-sm font-semibold text-indigo-700 marker:content-none [&::-webkit-details-marker]:hidden"
      >
        <span>{names.length} categories</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-2 flex max-w-72 flex-wrap gap-1.5" aria-label="Selected categories">
        {names.map((name) => (
          <span key={name} className="max-w-full break-words rounded-md bg-slate-100 px-2 py-1 text-xs font-medium leading-4 text-slate-700">
            {name}
          </span>
        ))}
      </div>
    </details>
  );
}

function Badge({ children, className = '', icon: Icon }: { 
  children: React.ReactNode; 
  className?: string;
  icon?: LucideIcon;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-all duration-200 ${className}`}
    >
      {Icon && <Icon className="h-3 w-3" />}
      {children}
    </span>
  );
}

type SortOrder = 'newest' | 'updated' | 'price-asc' | 'price-desc';
const SORT_ORDERS: SortOrder[] = ['newest', 'updated', 'price-asc', 'price-desc'];
const PER_PAGE_CHOICES = [6, 12, 24, 50];
const DEFAULT_PER_PAGE = 12;
type TabFilter = 'all' | 'published' | 'draft' | 'featured' | 'archived';

export function ToursListClient({ tours }: { tours: TourType[] }) {
  const { selectedCurrency } = useSettings();
  const CurrencyIcon = selectedCurrency.code === 'USD' ? DollarSign : Euro;
  const searchParams = useSearchParams();

  // The view lives in the address, so coming back from a trip finds the same list again.
  const initialPage = parseInt(searchParams.get('page') || '1', 10);
  const initialSort = searchParams.get('sort') as SortOrder | null;
  const initialPerPage = Number(searchParams.get('show'));

  const [activeTab, setActiveTab] = useState<TabFilter>((searchParams.get('status') as TabFilter) || 'all');
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [view, setView] = useState<'table' | 'cards'>('table');
  const [sortBy, setSortBy] = useState<SortOrder>(initialSort && SORT_ORDERS.includes(initialSort) ? initialSort : 'newest');
  const [editorFilter, setEditorFilter] = useState<string>(searchParams.get('editor') || '');
  const [perPage, setPerPage] = useState(PER_PAGE_CHOICES.includes(initialPerPage) ? initialPerPage : DEFAULT_PER_PAGE);
  const [wantedPage, setPage] = useState(initialPage > 0 ? initialPage : 1);

  const viewQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (activeTab !== 'all') params.set('status', activeTab);
    if (query.trim()) params.set('q', query.trim());
    if (editorFilter) params.set('editor', editorFilter);
    if (sortBy !== 'newest') params.set('sort', sortBy);
    if (perPage !== DEFAULT_PER_PAGE) params.set('show', String(perPage));
    if (wantedPage > 1) params.set('page', String(wantedPage));
    return params.toString();
  }, [activeTab, query, editorFilter, sortBy, perPage, wantedPage]);

  useEffect(() => {
    window.history.replaceState(null, '', `${window.location.pathname}${viewQuery ? `?${viewQuery}` : ''}`);
  }, [viewQuery]);

  const formatPrice = (p?: number) => {
    if (p === undefined || p === null) return '—';
    return `${selectedCurrency.symbol}${Number(p).toFixed(2)}`;
  };

  // Helper function to build edit URL with preserved state
  const getEditUrl = (tourId: string) => {
    return `/admin/tours/edit/${tourId}${viewQuery ? `?returnTo=${encodeURIComponent(`/admin/tours?${viewQuery}`)}` : ''}`;
  };

  const getPreviewUrl = (tour: TourType) => storefrontPreviewUrl(
    contentPath('tour', tour.slug || '', tour.urlType),
    {
      configuredBaseUrl: process.env.NEXT_PUBLIC_BASE_URL,
      adminOrigin: typeof window !== 'undefined' ? window.location.origin : null,
    },
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = [...tours];

    // Archived is derived from archivedAt rather than stored as a status, so
    // every existing isPublished query stays correct and nothing needs migrating.
    // Archived tours are kept out of the other tabs — the point of archiving is
    // that they stop cluttering Drafts.
    if (activeTab === 'archived') {
      list = list.filter((t) => isArchived(t));
    } else {
      list = list.filter((t) => !isArchived(t));
      if (activeTab === 'published') {
        list = list.filter((t) => t.isPublished === true);
      } else if (activeTab === 'draft') {
        list = list.filter((t) => t.isPublished !== true);
      } else if (activeTab === 'featured') {
        list = list.filter((t) => t.isFeatured === true);
      }
    }

    if (editorFilter) {
      list = list.filter((tour) => editorLabel(tour) === editorFilter);
    }

    // Apply search filter
    if (q) {
      list = list.filter((tour) => matchesTourAdminSearch(tour, q));
    }

    // Apply sorting
    if (sortBy === 'newest')
      list.sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
    // Last modified: editors asked to find what they touched most recently.
    if (sortBy === 'updated')
      list.sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
    if (sortBy === 'price-asc')
      list.sort(
        (a, b) => (a.discountPrice || a.price || 0) - (b.discountPrice || b.price || 0)
      );
    if (sortBy === 'price-desc')
      list.sort(
        (a, b) => (b.discountPrice || b.price || 0) - (a.discountPrice || a.price || 0)
      );

    return list;
  }, [tours, query, sortBy, activeTab, editorFilter]);

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  // An address, or a larger page size, can ask for a page the list no longer has.
  const page = Math.min(wantedPage, totalPages);
  const paginated = filtered.slice((page - 1) * perPage, page * perPage);

  // Back to the first page when a filter changes, but not when the list opens on the page it was left on.
  const filterKey = [query, sortBy, activeTab, editorFilter].join('\n');
  const shownFilterKey = useRef(filterKey);
  useEffect(() => {
    if (shownFilterKey.current === filterKey) return;
    shownFilterKey.current = filterKey;
    queueMicrotask(() => setPage(1));
  }, [filterKey]);

  // Calculate counts for each tab
  const tabCounts = useMemo(() => {
    const live = tours.filter((t) => !isArchived(t));
    return {
      all: live.length,
      published: live.filter((t) => t.isPublished === true).length,
      draft: live.filter((t) => t.isPublished !== true).length,
      featured: live.filter((t) => t.isFeatured === true).length,
      archived: tours.filter((t) => isArchived(t)).length,
    };
  }, [tours]);

  // Who has touched these tours — built from the loaded set so the list only
  // ever offers names that will actually match something.
  const editorOptions = useMemo(() => {
    const names = new Set<string>();
    for (const tour of tours) {
      const label = editorLabel(tour);
      if (label) names.add(label);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [tours]);

  const tabs = [
    { id: 'all' as TabFilter, label: 'All Tours', icon: FileText, count: tabCounts.all },
    { id: 'published' as TabFilter, label: 'Published', icon: CheckCircle, count: tabCounts.published },
    { id: 'draft' as TabFilter, label: 'Draft', icon: Edit3, count: tabCounts.draft },
    { id: 'featured' as TabFilter, label: 'Featured', icon: Star, count: tabCounts.featured },
    { id: 'archived' as TabFilter, label: 'Trash', icon: Archive, count: tabCounts.archived },
  ];

  return (
    <div className="space-y-8">
      {/* Tabs Section */}
      <div className="bg-gradient-to-br from-white to-slate-50 backdrop-blur-sm border border-slate-200/60 rounded-2xl shadow-xl shadow-slate-200/40 p-6">
        <div className="flex items-center gap-2 overflow-x-auto pb-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-5 py-3 rounded-xl font-semibold text-sm transition-all duration-200 whitespace-nowrap ${
                  isActive
                    ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-lg shadow-indigo-500/30'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200 hover:border-slate-300'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Enhanced Header Controls */}
      <div className="bg-gradient-to-br from-white to-slate-50 backdrop-blur-sm border border-slate-200/60 rounded-2xl shadow-xl shadow-slate-200/40 p-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {/* Search and Filter Section */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4 flex-1 max-w-2xl">
            {/* Enhanced Search */}
            <div className="relative flex-1">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                <Search className="h-5 w-5 text-slate-400" />
              </div>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search tours, destinations, Tour ID or Option ID..."
                className="w-full pl-12 pr-4 py-3.5 bg-white border border-slate-300 rounded-xl shadow-sm placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all duration-200 text-slate-700 font-medium"
              />
            </div>

            {/* Filter by the person who created or last edited a tour */}
            {editorOptions.length > 0 && (
              <div className="relative sm:w-56">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <Filter className="h-4 w-4 text-slate-400" />
                </div>
                <select
                  value={editorFilter}
                  onChange={(e) => setEditorFilter(e.target.value)}
                  className="w-full pl-11 pr-4 py-3.5 bg-white border border-slate-300 rounded-xl shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all duration-200 appearance-none cursor-pointer text-slate-700 font-medium"
                >
                  <option value="">👤 Any editor</option>
                  {editorOptions.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
                <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none">
                  <svg className="h-5 w-5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </div>
            )}

            {/* Enhanced Sort Dropdown */}
            <div className="relative sm:w-56">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                <ArrowUpDown className="h-4 w-4 text-slate-400" />
              </div>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="w-full pl-11 pr-4 py-3.5 bg-white border border-slate-300 rounded-xl shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all duration-200 appearance-none cursor-pointer text-slate-700 font-medium"
              >
                <option value="newest">📅 Newest First</option>
                <option value="updated">🕒 Last Modified</option>
                <option value="price-asc">💰 Price: Low to High</option>
                <option value="price-desc">💰 Price: High to Low</option>
              </select>
              <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none">
                <svg className="h-5 w-5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            </div>
          </div>

          {/* View Toggle Buttons */}
          <div className="flex items-center gap-2 bg-slate-100 rounded-xl p-1">
            <button
              onClick={() => setView('cards')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all duration-200 ${
                view === 'cards' 
                  ? 'bg-white text-indigo-600 shadow-sm border border-indigo-200/60' 
                  : 'text-slate-600 hover:text-slate-800 hover:bg-slate-200/60'
              }`}
            >
              <Grid className="w-4 h-4" />
              <span className="hidden sm:inline">Cards</span>
            </button>
            <button
              onClick={() => setView('table')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all duration-200 ${
                view === 'table' 
                  ? 'bg-white text-indigo-600 shadow-sm border border-indigo-200/60' 
                  : 'text-slate-600 hover:text-slate-800 hover:bg-slate-200/60'
              }`}
            >
              <List className="w-4 h-4" />
              <span className="hidden sm:inline">Table</span>
            </button>
          </div>
        </div>

        {/* Results Summary */}
        <div className="flex items-center justify-between mt-6 pt-6 border-t border-slate-200/60">
          <div className="flex items-center gap-2 text-sm">
            <div className="flex items-center gap-2 text-slate-600">
              <Eye className="h-4 w-4" />
              <span className="font-medium">{total}</span>
              <span>tour{total !== 1 ? 's' : ''} found</span>
              {query && (
                <>
                  <span>for</span>
                  <span className="px-2 py-1 bg-indigo-100 text-indigo-700 rounded-lg font-semibold">&quot;{query}&quot;</span>
                </>
              )}
            </div>
          </div>
          
          {/* Per Page Selector */}
          <div className="hidden sm:flex items-center gap-2 text-sm text-slate-600">
            <span>Show</span>
            <select
              value={perPage}
              onChange={(e) => setPerPage(Number(e.target.value))}
              className="px-3 py-1 border border-slate-300 rounded-lg bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {PER_PAGE_CHOICES.map((count) => <option key={count} value={count}>{count}</option>)}
            </select>
            <span>per page</span>
          </div>
        </div>
      </div>

      {/* Content */}
      {view === 'table' ? (
        // Enhanced Table View
        <div className="bg-gradient-to-br from-white to-slate-50/50 backdrop-blur-sm border border-slate-200/60 rounded-2xl shadow-xl shadow-slate-200/40 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] table-fixed">
              <colgroup>
                <col className="w-[40%]" />
                <col className="w-[18%]" />
                <col className="w-[18%]" />
                <col className="w-[10%]" />
                <col className="w-[14%]" />
              </colgroup>
              <thead className="bg-gradient-to-r from-slate-100 to-slate-50 border-b border-slate-200/60">
                <tr>
                  <th className="px-6 py-4 text-left text-xs font-bold text-slate-600 uppercase tracking-wider">Tour</th>
                  <th className="px-6 py-4 text-left text-xs font-bold text-slate-600 uppercase tracking-wider">
                    <div className="flex items-center gap-1">
                      <MapPin className="h-3 w-3" />
                      Destination
                    </div>
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-bold text-slate-600 uppercase tracking-wider">
                    <div className="flex items-center gap-1">
                      <Filter className="h-3 w-3" />
                      Category
                    </div>
                  </th>
                  <th className="px-6 py-4 text-left text-xs font-bold text-slate-600 uppercase tracking-wider">
                    <div className="flex items-center gap-1">
                      <CurrencyIcon className="h-3 w-3" />
                      Price
                    </div>
                  </th>
                  <th className="px-6 py-4 text-right text-xs font-bold text-slate-600 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginated.map((t, index) => (
                  <tr 
                    key={t._id} 
                    className={`group hover:bg-gradient-to-r hover:from-indigo-50/30 hover:to-purple-50/30 transition-all duration-200 ${
                      index % 2 === 0 ? 'bg-white' : 'bg-slate-50/30'
                    }`}
                  >
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-4">
                        {t.image && (
                          <div className="h-16 w-28 rounded-xl overflow-hidden bg-slate-100 shrink-0 shadow-sm group-hover:shadow-md transition-all duration-200">
                            <Image
                              src={t.image}
                              alt={t.title || t.name || 'tour'}
                              width={112}
                              height={64}
                              className="object-cover w-full h-full group-hover:scale-105 transition-transform duration-200"
                            />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-2">
                          <Link
                            href={getEditUrl(t._id)}
                            className="block whitespace-normal break-words text-sm font-semibold leading-5 text-slate-900 transition-colors hover:text-indigo-600 group-hover:text-indigo-600"
                            title={t.title || t.name}
                          >
                            {t.title || t.name}
                          </Link>
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <Calendar className="h-3 w-3" />
                            <span>{t.duration}</span>
                            {t.isFeatured && (
                              <Badge 
                                className="bg-gradient-to-r from-yellow-100 to-yellow-200 text-yellow-800 border border-yellow-300" 
                                icon={Star}
                              >
                                Featured
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="text-sm font-medium text-slate-700">{t.destination?.name || 'N/A'}</span>
                    </td>
                    <td className="px-6 py-4">
                      <CategoryCell tour={t} />
                    </td>
                    <td className="px-6 py-4">
                      <span className="text-sm font-bold text-slate-900">{formatPrice(t.discountPrice ?? t.price)}</span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {t.slug && (
                          <a
                            href={getPreviewUrl(t)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
                            title="Open public tour"
                          >
                            <Eye className="h-5 w-5" />
                          </a>
                        )}
                        <TourActions tourId={t._id} isArchived={isArchived(t)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {paginated.length === 0 && (
            <div className="text-center py-16">
              <div className="w-24 h-24 mx-auto mb-4 bg-slate-100 rounded-full flex items-center justify-center">
                <Search className="w-10 h-10 text-slate-400" />
              </div>
              <h3 className="text-lg font-semibold text-slate-700 mb-2">No tours found</h3>
              <p className="text-slate-500">
                {query ? 'Try adjusting your search criteria.' : 'Create your first tour to get started.'}
              </p>
            </div>
          )}
        </div>
      ) : (
        // Enhanced Cards View
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {paginated.map((t) => (
            <div 
              key={t._id} 
              className="group bg-white border border-slate-200/60 rounded-2xl overflow-hidden shadow-lg hover:shadow-2xl transition-all duration-300 transform hover:-translate-y-1"
            >
              {/* Card Image */}
              {t.image && (
                <div className="relative h-48 overflow-hidden bg-gradient-to-br from-slate-100 to-slate-200">
                  <Image 
                    src={t.image} 
                    alt={t.title || t.name || 'tour'} 
                    fill 
                    style={{ objectFit: 'cover' }} 
                    className="w-full h-full group-hover:scale-110 transition-transform duration-300" 
                  />
                  
                  {/* Badges Overlay */}
                  <div className="absolute top-3 left-3 flex flex-col gap-2">
                    {t.isFeatured && (
                      <Badge 
                        className="bg-gradient-to-r from-yellow-400 to-yellow-500 text-white shadow-lg" 
                        icon={Star}
                      >
                        Featured
                      </Badge>
                    )}
                  </div>

                  {/* Price Overlay */}
                  <div className="absolute bottom-3 right-3">
                    <div className="bg-white/95 backdrop-blur-sm rounded-xl px-3 py-2 shadow-lg border border-white/60">
                      <div className="text-lg font-bold text-slate-900">{formatPrice(t.discountPrice ?? t.price)}</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Card Content */}
              <div className="p-6 space-y-4">
                {/* Title and Actions */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <Link
                      href={getEditUrl(t._id)}
                      className="block text-lg font-bold text-slate-900 hover:text-indigo-600 transition-colors truncate group-hover:text-indigo-600 mb-2"
                      title={t.title || t.name}
                    >
                      {t.title || t.name}
                    </Link>
                    
                    {/* Location and Category */}
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm text-slate-600">
                        <MapPin className="h-4 w-4 text-slate-400" />
                        <span className="truncate">{t.destination?.name || 'N/A'}</span>
                      </div>
                      <div className="flex items-center gap-2 text-sm text-slate-600">
                        <Filter className="h-4 w-4 text-slate-400" />
                        <span className="truncate">{getCategoryNames(t) || 'N/A'}</span>
                      </div>
                    </div>
                  </div>
                  
                  <div className="flex-shrink-0">
                    <TourActions tourId={t._id} isArchived={isArchived(t)} />
                  </div>
                </div>

                {t.slug && (
                  <a
                    href={getPreviewUrl(t)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    <Eye className="h-4 w-4" />
                    <span>View public tour</span>
                  </a>
                )}

                {/* Duration and Date */}
                <div className="flex items-center justify-between pt-4 border-t border-slate-100">
                  <div className="flex items-center gap-2 text-sm text-slate-500">
                    <Calendar className="h-4 w-4" />
                    <span>{t.duration}</span>
                  </div>
                  <div className="text-xs text-slate-400">
                    {t.createdAt ? new Date(t.createdAt).toLocaleDateString() : 'N/A'}
                  </div>
                </div>

                {/* Show price for tours without images */}
                {!t.image && (
                  <div className="pt-2 border-t border-slate-100">
                    <div className="text-lg font-bold text-slate-900">{formatPrice(t.discountPrice ?? t.price)}</div>
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Empty State for Cards */}
          {paginated.length === 0 && (
            <div className="col-span-full text-center py-16">
              <div className="w-24 h-24 mx-auto mb-6 bg-gradient-to-br from-slate-100 to-slate-200 rounded-full flex items-center justify-center">
                <Search className="w-10 h-10 text-slate-400" />
              </div>
              <h3 className="text-xl font-bold text-slate-700 mb-3">No tours found</h3>
              <p className="text-slate-500 max-w-md mx-auto">
                {query ? 'Try adjusting your search criteria or browse all tours.' : 'Create your first tour to get started.'}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Enhanced Pagination */}
      {totalPages > 1 && (
        <div className="bg-gradient-to-br from-white to-slate-50 backdrop-blur-sm border border-slate-200/60 rounded-2xl shadow-xl shadow-slate-200/40 p-6">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            {/* Results Info */}
            <div className="text-sm text-slate-600 font-medium">
              Showing <span className="font-bold text-slate-900">{((page - 1) * perPage) + 1}</span> to{' '}
              <span className="font-bold text-slate-900">{Math.min(page * perPage, total)}</span> of{' '}
              <span className="font-bold text-slate-900">{total}</span> tours
            </div>
            
            {/* Pagination Controls */}
            <div className="flex items-center gap-2">
              <button 
                onClick={() => setPage(Math.max(1, page - 1))} 
                disabled={page === 1} 
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 text-sm font-medium text-slate-700 hover:text-slate-900 shadow-sm disabled:shadow-none"
              >
                <ChevronLeft className="h-4 w-4" />
                <span className="hidden sm:inline">Previous</span>
              </button>
              
              {/* Page Numbers */}
              <div className="flex items-center gap-1">
                {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                  let pageNum;
                  if (totalPages <= 5) {
                    pageNum = i + 1;
                  } else if (page <= 3) {
                    pageNum = i + 1;
                  } else if (page >= totalPages - 2) {
                    pageNum = totalPages - 4 + i;
                  } else {
                    pageNum = page - 2 + i;
                  }
                  
                  return (
                    <button
                      key={pageNum}
                      onClick={() => setPage(pageNum)}
                      className={`w-10 h-10 rounded-xl text-sm font-semibold transition-all duration-200 ${
                        page === pageNum
                          ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-lg'
                          : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200 shadow-sm'
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
              </div>
              
              <button 
                onClick={() => setPage(Math.min(totalPages, page + 1))} 
                disabled={page === totalPages} 
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 text-sm font-medium text-slate-700 hover:text-slate-900 shadow-sm disabled:shadow-none"
              >
                <span className="hidden sm:inline">Next</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
