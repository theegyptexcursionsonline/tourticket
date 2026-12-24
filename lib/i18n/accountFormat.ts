import { parseLocalDate } from '@/utils/date';
import { formatBookingDate } from '@/lib/i18n/bookingDates';

/**
 * A booking date is a calendar day in Egypt, not a moment:
 * "2026-11-26T00:00:00.000Z" must read as the 26th everywhere.
 */
export function bookingDay(
  value: string | Date | null | undefined,
  locale: string,
  options?: Intl.DateTimeFormatOptions,
): string {
  const text = value instanceof Date && !Number.isNaN(value.getTime()) ? value.toISOString() : String(value ?? '');
  const day = parseLocalDate(text.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? text);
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
