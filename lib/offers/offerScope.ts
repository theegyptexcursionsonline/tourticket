import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';

/**
 * Special offers share one collection with the other sites. This site shows its
 * own offers and those marked for every site; it changes only its own.
 */
export const VISIBLE_OFFER_FILTER = {
  $or: [...DEFAULT_TENANT_FILTER.$or, { tenantId: 'all' }],
};
export const OWN_OFFER_FILTER = DEFAULT_TENANT_FILTER;

export const SHARED_OFFER_MESSAGE = 'This offer belongs to every site and cannot be changed here.';
