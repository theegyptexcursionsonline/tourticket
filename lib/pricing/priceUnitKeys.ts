import type { PriceUnit } from '@/lib/pricing/effectivePrice';

/** Message names under "price" for what a shown price pays for. */
export const PRICE_UNIT_KEYS: Record<PriceUnit, 'perPerson' | 'perCouple' | 'perFamily' | 'perGroup'> = {
  person: 'perPerson',
  couple: 'perCouple',
  family: 'perFamily',
  group: 'perGroup',
};
