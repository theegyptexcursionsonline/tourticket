// Search options for the Pages form pickers: tours to embed, and other
// pages/categories to link. Returns light rows (id, title, slug, image).
import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import Tour from '@/lib/models/Tour';
import AttractionPage from '@/lib/models/AttractionPage';
import Category from '@/lib/models/Category';
import Destination from '@/lib/models/Destination';
import { requireAdminAuth } from '@/lib/auth/adminAuth';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { findMatchingTourOptionIds } from '@/lib/admin/tourOptionIdentifiers';
import { hasGermanLikeContent, selectLocalizedTours, TOUR_LOCALE_FIELDS } from '@/lib/i18n/localizedCollections';
import { SYSTEM_PARENT_PAGES } from '@/lib/content/contentNavigation';

const LIMIT = 20;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isObjectId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

export async function GET(request: NextRequest) {
  const adminAuth = await requireAdminAuth(request, { permissions: ['manageContent'] });
  if (adminAuth instanceof NextResponse) return adminAuth;

  try {
    await dbConnect();

    const { searchParams } = new URL(request.url);
    const kind = searchParams.get('kind') || 'tours';
    const q = (searchParams.get('q') || '').trim();
    const excludeId = searchParams.get('excludeId');
    const idsParam = (searchParams.get('ids') || '').trim();

    const search = q ? new RegExp(escapeRegex(q), 'i') : null;
    // Explicit id lookup lets the form label already-selected items on edit.
    const ids = idsParam ? idsParam.split(',').filter(Boolean).slice(0, 100) : null;

    if (kind === 'tours') {
      const filter: Record<string, unknown> = ids
        ? { $and: [DEFAULT_TENANT_FILTER, { _id: { $in: ids } }] }
        : search
          ? {
              $and: [
                DEFAULT_TENANT_FILTER,
                {
                  $or: [
                    { title: search },
                    { slug: search },
                    { 'bookingOptions.pricingKey': q },
                    { 'bookingOptions.id': q },
                    ...(isObjectId(q) ? [{ _id: q }] : []),
                    ...(isObjectId(q) ? [{ 'bookingOptions._id': q }] : []),
                  ],
                },
              ],
            }
          : DEFAULT_TENANT_FILTER;
      const tours = await Tour.find(filter)
        .select('title slug description image isPublished tenantId translations bookingOptions.pricingKey bookingOptions.id bookingOptions._id')
        .sort({ isFeatured: -1, rating: -1 })
        .limit(ids ? ids.length : LIMIT * 4)
        .lean();
      // Preserve exact selected-id lookups so a legacy selection can still be
      // seen and removed. Interactive search is English-only and de-duplicated
      // by slug so translated copy documents never appear twice.
      const visibleTours = ids
        ? tours
        : selectLocalizedTours(tours as unknown as Array<Record<string, unknown>>, 'en')
            .filter((tour) => !hasGermanLikeContent(tour, TOUR_LOCALE_FIELDS))
            .slice(0, LIMIT);
      return NextResponse.json({
        success: true,
        data: (visibleTours as Array<Record<string, unknown>>).map((tour) => ({
          id: String(tour._id),
          title: String(tour.title || ''),
          slug: String(tour.slug || ''),
          image: tour.image ? String(tour.image) : undefined,
          isPublished: tour.isPublished === true,
          matchedOptionIds: findMatchingTourOptionIds(tour.bookingOptions, q),
        })),
      });
    }

    if (kind === 'pages' || kind === 'parents') {
      const pageConditions: Record<string, unknown>[] = [DEFAULT_TENANT_FILTER, { archivedAt: null }];
      const categoryConditions: Record<string, unknown>[] = [DEFAULT_TENANT_FILTER, { archivedAt: null }];
      const pageFilter: Record<string, unknown> = { $and: pageConditions };
      const categoryFilter: Record<string, unknown> = { $and: categoryConditions };
      if (excludeId) pageFilter._id = { $ne: excludeId };
      if (ids) {
        pageConditions.push({ _id: excludeId ? { $in: ids, $ne: excludeId } : { $in: ids } });
        categoryConditions.push({ _id: { $in: ids } });
      } else if (search) {
        pageConditions.push({ $or: [{ title: search }, { slug: search }] });
        categoryConditions.push({ $or: [{ name: search }, { slug: search }] });
      }

      const destinationConditions: Record<string, unknown>[] = [DEFAULT_TENANT_FILTER, { archivedAt: null }];
      const destinationFilter: Record<string, unknown> = { $and: destinationConditions };
      if (excludeId) {
        categoryFilter._id = { $ne: excludeId };
        destinationFilter._id = { $ne: excludeId };
      }
      if (ids) {
        destinationConditions.push({ _id: { $in: ids } });
      } else if (search) {
        destinationConditions.push({ $or: [{ name: search }, { slug: search }] });
      }

      const [pages, categories, destinations] = await Promise.all([
        AttractionPage.find(pageFilter)
          .select('title slug heroImage pageType isPublished')
          .sort({ createdAt: -1 })
          .limit(ids ? ids.length : LIMIT)
          .lean(),
        Category.find(categoryFilter)
          .select('name slug heroImage isPublished')
          .sort({ createdAt: -1 })
          .limit(ids ? ids.length : LIMIT)
          .lean(),
        kind === 'parents'
          ? Destination.find(destinationFilter)
              .select('name slug image isPublished')
              .sort({ createdAt: -1 })
              .limit(ids ? ids.length : LIMIT)
              .lean()
          : Promise.resolve([]),
      ]);

      const systemParents = kind === 'parents'
        ? SYSTEM_PARENT_PAGES.filter((parent) => {
            if (excludeId && parent.id === excludeId) return false;
            if (ids) return Boolean(parent.id && ids.includes(parent.id));
            if (!search) return true;
            return search.test(parent.label) || search.test(parent.slug);
          })
        : [];

      return NextResponse.json({
        success: true,
        data: [
          ...systemParents.map((parent) => ({ ...parent, title: parent.label, isPublished: true })),
          ...(destinations as Array<Record<string, unknown>>).map((destination) => ({
            id: String(destination._id),
            title: String(destination.name || ''),
            label: String(destination.name || ''),
            slug: String(destination.slug || ''),
            image: destination.image ? String(destination.image) : undefined,
            kind: 'destination',
            isPublished: destination.isPublished !== false,
          })),
          ...(pages as unknown as Array<Record<string, unknown>>).map((page) => ({
            id: String(page._id),
            title: String(page.title || ''),
            label: String(page.title || ''),
            slug: String(page.slug || ''),
            image: page.heroImage ? String(page.heroImage) : undefined,
            kind: page.pageType === 'category' ? (kind === 'parents' ? 'category-2' : 'category-landing') : 'attraction',
            isPublished: page.isPublished === true,
          })),
          ...(categories as Array<Record<string, unknown>>).map((category) => ({
            id: String(category._id),
            title: String(category.name || ''),
            label: String(category.name || ''),
            slug: String(category.slug || ''),
            image: category.heroImage ? String(category.heroImage) : undefined,
            kind: 'category',
            isPublished: category.isPublished !== false,
          })),
        ],
      });
    }

    return NextResponse.json({ success: false, error: 'Unknown kind' }, { status: 400 });
  } catch (error) {
    console.error('Pages options error:', error);
    return NextResponse.json({ success: false, error: 'Failed to load options' }, { status: 500 });
  }
}
