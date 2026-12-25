/**
 * Contact details that were filled in as samples and never belonged to anybody.
 *
 * Every brand record was set up with one, so guests were given numbers nobody
 * answers and addresses on domains that do not exist (checked 25 Dec 2026). The
 * records stay as they are; these exact values are never put in a mail. Entering
 * a real number or address in the brand's record makes it appear at once,
 * because only these values are held back.
 *
 * The brand sites keep the same list for their own pages and mails.
 */
const SAMPLE_NUMBERS = new Set([
  '201000000000',
  '201000000001',
  '201000000002',
  '201000000003',
  '201000000004',
  '201000000005',
  '201000000006',
  '201000000007',
  '201000000008',
  '201000000009',
  '201001234567',
  '200000000000',
]);

const UNREACHABLE_ADDRESSES = new Set([
  'info@cairoausfluege.de',
  'support@cairoausfluege.de',
  'info@marsaalamexcursions.com',
  'support@marsaalamexcursions.com',
]);

/** The number as entered, or undefined when there is none to give out. */
export function publishedNumber(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const digits = value.replace(/\D/g, '').replace(/^00/, '');
  return !digits || SAMPLE_NUMBERS.has(digits) ? undefined : value;
}

/** The address as entered, or undefined when mail to it cannot arrive. */
export function publishedAddress(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return UNREACHABLE_ADDRESSES.has(value.trim().toLowerCase()) ? undefined : value;
}
