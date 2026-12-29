import Tour from '@/lib/models/Tour';
import Destination from '@/lib/models/Destination';
import { localizeEntityFields } from '@/lib/i18n/contentLocalization';
import { searchLocale } from '@/lib/search/tourSearch';
import { defaultLocale } from '@/i18n/config';
import type { PopulatedBookingTour } from '@/lib/types/populatedBooking';

/** The language a customer page asks its bookings in (`?locale=ar`). */
export const bookingLocale = (request: Request) => searchLocale(new URL(request.url).searchParams.get('locale'));

const wording = (locale: string, fields: string[]) =>
  (locale === defaultLocale ? '' : fields.map((field) => ` translations.${locale}.${field}`).join(''));

/** A booking keeps its option by the English name; the translation sits at the same place of the trip's list. */
const optionWording = (locale: string) =>
  (locale === defaultLocale ? '' : ` bookingOptions.label translations.${locale}.bookingOptions`);

/** What the account pages show of a booked tour, with this language's wording only. */
export const customerTourPopulate = (locale: string) => ({
  path: 'tour',
  model: Tour,
  select: `title slug urlType image images duration rating discountPrice destination${wording(locale, ['title', 'duration'])}${optionWording(locale)}`,
  populate: { path: 'destination', model: Destination, select: `name slug${wording(locale, ['name'])}` },
});

const written = (record: object, locale: string, fields: string[]) => {
  const { translations: _wording, ...rest } = localizeEntityFields(record as Record<string, unknown>, locale, fields, locale);
  return rest;
};

/** The tour in the page language, or null when the tour is no longer in the catalogue. */
export function customerTour(tour: unknown, locale: string): (PopulatedBookingTour & { id: unknown }) | null {
  if (!tour || typeof tour !== 'object') return null;
  const { bookingOptions: _options, ...card } = written(tour, locale, ['title', 'duration']);
  if (card.destination && typeof card.destination === 'object') card.destination = written(card.destination, locale, ['name']);
  return { ...card, id: card._id } as unknown as PopulatedBookingTour & { id: unknown };
}

type OptionName = { label?: unknown };

/**
 * The booked option with its name in the page language. It is found by the name it was booked
 * under; when staff have since renamed the option, the guest keeps the name they paid for.
 */
export function customerOption<T>(option: T, tour: unknown, locale: string): T {
  const booked = option as { title?: unknown } | null | undefined;
  if (!booked || typeof booked.title !== 'string' || locale === defaultLocale || !tour || typeof tour !== 'object') return option;
  const { bookingOptions, translations } = tour as {
    bookingOptions?: OptionName[]; translations?: Record<string, { bookingOptions?: OptionName[] } | undefined>;
  };
  const place = Array.isArray(bookingOptions) ? bookingOptions.findIndex((entry) => entry?.label === booked.title) : -1;
  const name = place < 0 ? undefined : translations?.[locale]?.bookingOptions?.[place]?.label;
  return typeof name === 'string' && name.trim() ? { ...option, title: name } : option;
}
