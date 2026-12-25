import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';

/**
 * What a visitor may see of a review. A review record also holds the
 * reviewer's email address, so public code never passes a whole record on.
 * Staff hide a review by un-approving it; hidden reviews are not public.
 */
export const PUBLIC_REVIEW_FILTER = { verified: true, ...DEFAULT_TENANT_FILTER };

export const PUBLIC_REVIEW_FIELDS = 'tour rating title comment userName verified helpful createdAt user';

export const ANONYMOUS_REVIEWER = 'Verified traveller';

/** Older records could hold an email address where the name belongs. */
export function publicReviewerName(name: unknown): string {
  const value = typeof name === 'string' ? name.trim() : '';
  return value && !value.includes('@') ? value : ANONYMOUS_REVIEWER;
}

interface StoredReview {
  _id?: unknown;
  tour?: unknown;
  rating?: number;
  title?: string;
  comment?: string;
  userName?: string;
  verified?: boolean;
  helpful?: number;
  createdAt?: unknown;
  user?: unknown;
}

const idOf = (value: unknown): string | undefined => {
  if (!value) return undefined;
  const nested = typeof value === 'object' ? (value as { _id?: unknown })._id : undefined;
  return String(nested || value);
};

/** Copies the public fields by name, so a field added to the record later stays private. */
export function toPublicReview(review: StoredReview) {
  const picture = (review.user as { picture?: string } | null | undefined)?.picture;
  const name = publicReviewerName(review.userName);
  return {
    _id: String(review._id),
    tour: idOf(review.tour),
    rating: review.rating,
    title: review.title,
    comment: review.comment,
    userName: name,
    verified: review.verified,
    helpful: review.helpful,
    createdAt: review.createdAt,
    // The id lets a signed-in customer recognise their own review.
    user: { _id: idOf(review.user), name, ...(picture ? { picture } : {}) },
  };
}
