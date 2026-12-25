import Tour from '@/lib/models/Tour';
import { CUSTOMER_PRICE_FIELDS, fromPriceText, type CustomerPricedTour } from '@/lib/pricing/effectivePrice';
import { PUBLIC_CONTENT_FILTER } from '@/lib/content/publicContentFilter';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';

export type WelcomeTourRecommendation = {
  title: string;
  slug: string;
  images?: string[];
  /** "From $45", as the trip page shows it; null when the tour has no price. */
  fromPrice: string | null;
  urlType?: string;
};

/** Only recommend current, public tours owned by the main EEO tenant. */
export async function loadWelcomeTourRecommendations(limit = 3) {
  const safeLimit = Math.max(1, Math.min(3, Math.floor(Number(limit)) || 3));
  const tours = await Tour.find({ ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER })
    .select(`title slug images urlType ${CUSTOMER_PRICE_FIELDS}`)
    .sort({ updatedAt: -1, _id: -1 })
    .limit(safeLimit)
    .lean<Array<Omit<WelcomeTourRecommendation, 'fromPrice'> & CustomerPricedTour>>();
  return tours.map(({ title, slug, images, urlType, ...pricing }): WelcomeTourRecommendation => ({
    title, slug, images, urlType, fromPrice: fromPriceText(pricing),
  }));
}
