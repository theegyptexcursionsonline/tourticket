import { unstable_cache } from 'next/cache';
import dbConnect from '@/lib/dbConnect';
import Tour from '@/lib/models/Tour';
import Blog from '@/lib/models/Blog';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { DEFAULT_TENANT_ID } from '@/lib/tenant/tenantScope';
import { PUBLIC_CONTENT_FILTER } from '@/lib/content/publicContentFilter';
import { CUSTOMER_PRICE_FIELDS, listingFromPrice, type CustomerPricedTour } from '@/lib/pricing/effectivePrice';
import { CATEGORY_PAGES_TAG } from '@/lib/storefront/revalidateTourStorefront';

export interface OnSale {
  /** Every trip on sale with the price a guest sees; null is "price on request". */
  trips: Record<string, number | null>;
  /** Every published article. */
  articles: string[];
}

export async function readOnSale(): Promise<OnSale> {
  await dbConnect();
  const [tours, blogs] = await Promise.all([
    Tour.find({ ...PUBLIC_CONTENT_FILTER, ...DEFAULT_TENANT_FILTER }).select(CUSTOMER_PRICE_FIELDS).lean(),
    Blog.find({ status: 'published', ...DEFAULT_TENANT_FILTER }).select('_id').lean(),
  ]);
  return {
    trips: Object.fromEntries(tours.map((tour) => [String(tour._id), listingFromPrice(tour as unknown as CustomerPricedTour)])),
    articles: blogs.map((blog) => String(blog._id)),
  };
}

/** At most five minutes old, and read again after every save by staff. */
export const getOnSale = unstable_cache(readOnSale, ['search-on-sale', DEFAULT_TENANT_ID], {
  revalidate: 300,
  tags: [CATEGORY_PAGES_TAG],
});
