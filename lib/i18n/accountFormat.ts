import { parseLocalDate } from '@/utils/date';
import { formatBookingDate } from '@/lib/i18n/bookingDates';

const CAIRO_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });

/**
 * A booking date is a calendar day in Egypt, not a moment:
 * "2026-11-26T00:00:00.000Z" must read as the 26th everywhere, and so must
 * "2026-11-25T22:00:00.000Z": older bookings keep midnight in Cairo and no separate day, and
 * were shown one day early (29 Dec 2026).
 */
export function bookingDay(
  value: string | Date | null | undefined,
  locale: string,
  options?: Intl.DateTimeFormatOptions,
): string {
  const text = value instanceof Date && !Number.isNaN(value.getTime()) ? value.toISOString() : String(value ?? '');
  const moment = /^\d{4}-\d{2}-\d{2}T/.test(text) ? new Date(text) : null;
  const day = parseLocalDate(
    moment && !Number.isNaN(moment.getTime()) ? CAIRO_DAY.format(moment) : text.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? text,
  );
  return day && !Number.isNaN(day.getTime()) ? formatBookingDate(day, locale, options) : '';
}

type Words = (key: string, values?: Record<string, string | number>) => string;

const PARTY = [['adultGuests', 'adults'], ['childGuests', 'children'], ['infantGuests', 'infants']] as const;

/** "2 adults, 1 child", or the plain number of guests for an older booking. */
export function partyLine(
  t: Words,
  party: { adultGuests?: number; childGuests?: number; infantGuests?: number },
  total: number,
  locale: string,
): string {
  const parts = PARTY.flatMap(([field, key]) => {
    const count = Number(party[field]) || 0;
    return count > 0 ? [t(`guests.${key}`, { count, n: count })] : [];
  });
  return parts.length > 0 ? parts.join(locale === 'ar' ? '، ' : ', ') : t('guests.guests', { count: total, n: total });
}
