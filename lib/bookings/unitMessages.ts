import type { CapacityAvailability } from '@/lib/bookings/unitPricing';

/**
 * What a whole-couple, family or group price is called, as message names, so
 * the panel says it in the visitor's language. The English helpers in
 * unitPricing stay for the server: receipts, mails and API answers.
 */
type CountValues = { count: number; n: string };
export type CountedMessage = [key: string, values: CountValues];

const UNITS: Record<string, { label: string; count: string }> = {
  'per person': { label: 'price.perPerson', count: 'price.unitsOther' },
  'per couple': { label: 'price.perCouple', count: 'price.unitsCouple' },
  'per family': { label: 'price.perFamily', count: 'price.unitsFamily' },
  'per group': { label: 'price.perGroup', count: 'price.unitsGroup' },
};

const unitOf = (type?: string | null) =>
  UNITS[String(type || '').trim().toLowerCase()] ?? { label: 'price.perBooking', count: 'price.unitsOther' };
// `n` is printed as it is, so every language shows Western digits; `count` picks the plural.
const counted = (key: string, count: number): CountedMessage => [key, { count, n: String(count) }];

export const unitLabelKey = (type?: string | null): string => unitOf(type).label;
export const unitCountMessage = (type: string | null | undefined, units: number): CountedMessage =>
  counted(unitOf(type).count, units);

/** Why an option cannot be booked for this party, or null when it can. */
export function capacityMessage(availability: CapacityAvailability): CountedMessage | null {
  if (availability.available) return null;
  return counted(
    availability.reason === 'below_minimum' ? 'booking.requiresAtLeast' : 'booking.availableUpTo',
    availability.limit,
  );
}
