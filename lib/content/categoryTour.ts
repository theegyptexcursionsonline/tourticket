import DestinationModel from '@/lib/models/Destination';
import CategoryModel from '@/lib/models/Category';
import TourModel from '@/lib/models/Tour';
import dbConnect from '@/lib/dbConnect';
import { localizeEntityFields } from '@/lib/i18n/contentLocalization';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { PUBLIC_CONTENT_FILTER } from '@/lib/content/publicContentFilter';
import {
  CATEGORY_TOUR_SELECT,
  categoryTourCategorySelect,
  categoryTourDestinationSelect,
  spokenTourSelect,
  toCategoryTourPayload,
} from '@/lib/content/storefrontTourPayload';

type TourRecord = Record<string, unknown>;

const match = { ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER };
export const categoryTourPlace = (locale: string) =>
  ({ path: 'destination', model: DestinationModel, match, select: categoryTourDestinationSelect(locale) });

/** A trip of a category page in the visitor's language, with its place. */
export function localizeCategoryTour(tour: TourRecord, locale: string): TourRecord {
  const localized: TourRecord = localizeEntityFields(tour, locale, [
    'title', 'description', 'longDescription', 'location', 'duration', 'includes', 'highlights',
    'whatsIncluded', 'whatsNotIncluded', 'tags', 'metaTitle', 'metaDescription',
  ]);
  if (localized.destination && typeof localized.destination === 'object') {
    localized.destination = localizeEntityFields(localized.destination as TourRecord, locale, ['name', 'description', 'country']);
  }
  // `category` is a list of references: each one is localized, never the list itself.
  const localizeKind = (value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? localizeEntityFields(value as TourRecord, locale, ['name'])
      : value;
  localized.category = Array.isArray(localized.category) ? localized.category.map(localizeKind) : localizeKind(localized.category);
  return localized;
}

/**
 * One trip as the booking panel of a list page needs it: options, extras, days and limits.
 * The page used to carry all of this for every trip (more than half of its 2 MB) for the one
 * trip a guest may open. Null when the trip is not on sale here.
 */
export async function readTripPanel(id: string, locale: string): Promise<TourRecord | null> {
  await dbConnect();
  const tour = await TourModel.findOne({ _id: id, ...PUBLIC_CONTENT_FILTER, ...DEFAULT_TENANT_FILTER })
    .select(spokenTourSelect(CATEGORY_TOUR_SELECT, locale))
    .populate(categoryTourPlace(locale))
    .populate({ path: 'category', model: CategoryModel, match, select: categoryTourCategorySelect(locale) })
    .lean();
  return tour ? toCategoryTourPayload(localizeCategoryTour(JSON.parse(JSON.stringify(tour)) as TourRecord, locale)) : null;
}
