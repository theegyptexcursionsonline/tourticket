import type { Types } from 'mongoose';
import { createHash, randomUUID } from 'crypto';
import ContentPublishReceipt from '@/lib/models/ContentPublishReceipt';
import { DEFAULT_TENANT_ID, isDefaultTenant, normalizeTenantId } from '@/lib/tenant/tenantScope';

// How long one publish attempt may hold its claim before another attempt may
// take it over. Publishes are single-request writes, so a minute is generous.
export const PUBLISH_CLAIM_LEASE_MS = 60_000;

// The adapter contract asks for the mapping to survive at least 24h.
export const PUBLISH_RECEIPT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Every engine publish must carry the UUID it persisted before its first
// attempt. Refusing a missing/malformed key is what prevents a legacy caller or
// manual request from bypassing the claim-before-effects contract.
export function readIdempotencyKey(value: string | null | undefined): {
  key: string | null;
  error: string | null;
} {
  const key = value?.trim() || '';
  if (!key) {
    return {
      key: null,
      error: 'Idempotency-Key header is required',
    };
  }
  if (!UUID_PATTERN.test(key)) {
    return { key: null, error: 'Idempotency-Key must be a valid UUID' };
  }
  return { key, error: null };
}

export function readExpectedRevision(value: unknown): {
  revision: number | null;
  error: string | null;
} {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    return {
      revision: null,
      error: 'expectedRevision must be a non-negative safe integer',
    };
  }
  return { revision: value as number, error: null };
}

export function updateReceiptScope(contentType: 'blog' | 'category'): string {
  return `${contentType}:update`;
}

// Order-independent serialization so a retry that re-serializes the same publish
// with different key ordering still hashes identically.
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`);
  return `{${entries.join(',')}}`;
}

export function hashPublishRequest(body: unknown): string {
  return createHash('sha256').update(stableStringify(body)).digest('hex');
}

export function receiptTenantId(tenantId: unknown): string {
  return isDefaultTenant(tenantId) ? DEFAULT_TENANT_ID : normalizeTenantId(tenantId)!;
}

export type PublishClaim = {
  outcome: 'proceed';
  receiptId: string;
  claimToken: string;
  // True when this attempt took over a stale claim, i.e. a previous attempt
  // died mid-publish. The caller must then treat an already-existing record
  // with the same natural key as its own work rather than a duplicate.
  resumed: boolean;
};

export type BeginPublishResult =
  | PublishClaim
  | { outcome: 'replay'; receiptId: string; status: number; body: Record<string, unknown> }
  | { outcome: 'error'; status: number; error: string };

function isDuplicateKeyError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { code?: number }).code === 11000);
}

function replayOf(receipt: {
  _id: unknown;
  statusCode?: number;
  response?: Record<string, unknown> | null;
}, contentType: string): Extract<BeginPublishResult, { outcome: 'replay' }> {
  const body = receipt.response ?? {};
  const legacyPublishedReceipt =
    (contentType === 'blog' || contentType === 'destination' || contentType === 'category')
    && typeof body.id === 'string'
    && typeof body.slug === 'string'
    && typeof body.liveUrl === 'string'
    && body.status === undefined
    && body.requiresManualPublish === undefined;

  return {
    outcome: 'replay',
    receiptId: String(receipt._id),
    status: receipt.statusCode ?? 200,
    body: legacyPublishedReceipt
      ? { ...body, status: 'published', requiresManualPublish: false }
      : body,
  };
}

/**
 * Claims the right to run one publish for an `Idempotency-Key`.
 *
 * - first sighting of a key → `proceed` (a `pending` receipt is written first)
 * - key already completed   → `replay` with the original response body
 * - key bound to a different request body → 409 (a genuine engine-side bug)
 * - key currently in flight → 503 so the engine backs off and retries
 * - key left `pending` by a dead attempt → `proceed` with `resumed: true`
 *
 * The receipt is never marked processed here — only `completePublish` does that,
 * and only after the content write has committed.
 */
export async function beginPublish(input: {
  idempotencyKey: string;
  tenantId: unknown;
  contentType: string;
  requestHash: string;
}): Promise<BeginPublishResult> {
  const tenantId = receiptTenantId(input.tenantId);
  const selector = {
    idempotencyKey: input.idempotencyKey,
    tenantId,
    contentType: input.contentType,
  };
  const now = new Date();
  const claimToken = randomUUID();

  try {
    const receipt = await ContentPublishReceipt.create({
      ...selector,
      requestHash: input.requestHash,
      state: 'pending',
      claimToken,
      claimExpiresAt: new Date(now.getTime() + PUBLISH_CLAIM_LEASE_MS),
      expiresAt: new Date(now.getTime() + PUBLISH_RECEIPT_TTL_MS),
    });
    return { outcome: 'proceed', receiptId: String(receipt._id), claimToken, resumed: false };
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
  }

  const existing = await ContentPublishReceipt.findOne(selector).lean<{
    _id: Types.ObjectId;
    requestHash: string;
    state: ContentPublishReceiptStateLike;
    statusCode?: number;
    response?: Record<string, unknown> | null;
  } | null>();

  if (!existing) {
    // Lost a race with a TTL expiry; the engine's retry will start cleanly.
    return {
      outcome: 'error',
      status: 503,
      error: 'Publish receipt was not readable; retry shortly',
    };
  }

  if (existing.requestHash !== input.requestHash) {
    return {
      outcome: 'error',
      status: 409,
      error: 'Idempotency-Key is already bound to a different request body',
    };
  }

  if (existing.state === 'completed') return replayOf(existing, input.contentType);

  // A `pending` receipt whose claim has lapsed belonged to an attempt that died.
  const reclaimed = await ContentPublishReceipt.findOneAndUpdate(
    {
      _id: existing._id,
      state: 'pending',
      $or: [
        { claimExpiresAt: { $lte: now } },
        { claimExpiresAt: { $exists: false } },
        { claimExpiresAt: null },
      ],
    },
    {
      $set: { claimToken, claimExpiresAt: new Date(now.getTime() + PUBLISH_CLAIM_LEASE_MS) },
    },
    { returnDocument: 'after' },
  ).lean<{ _id: unknown } | null>();

  if (reclaimed) {
    return { outcome: 'proceed', receiptId: String(reclaimed._id), claimToken, resumed: true };
  }

  // Either it completed while we looked, or another attempt still holds a live
  // claim. In-flight is transient, so 503 lets the engine retry with backoff
  // instead of burning its 4xx budget.
  const latest = await ContentPublishReceipt.findOne(selector).lean<{
    _id: unknown;
    state: ContentPublishReceiptStateLike;
    statusCode?: number;
    response?: Record<string, unknown> | null;
  } | null>();
  if (latest?.state === 'completed') return replayOf(latest, input.contentType);

  return {
    outcome: 'error',
    status: 503,
    error: 'A publish with this Idempotency-Key is already in progress; retry shortly',
  };
}

type ContentPublishReceiptStateLike = 'pending' | 'completed';

/**
 * Marks a claimed receipt processed. MUST be called only after the content
 * write has committed — that ordering is what makes a crashed publish safe to
 * retry instead of silently swallowed.
 */
export async function completePublish(
  claim: PublishClaim,
  status: number,
  body: Record<string, unknown>,
): Promise<void> {
  const result = await ContentPublishReceipt.updateOne(
    { _id: claim.receiptId, claimToken: claim.claimToken },
    {
      $set: {
        state: 'completed',
        statusCode: status,
        response: body,
        expiresAt: new Date(Date.now() + PUBLISH_RECEIPT_TTL_MS),
      },
      $unset: { claimToken: 1, claimExpiresAt: 1 },
    },
  );

  // A zero-row update means this request no longer owns the claim (for
  // example, its lease elapsed while the receiver write was in flight). Never
  // report success without a durable replay receipt: the caller must return a
  // retryable error and leave the pending receipt available for recovery.
  if (result.modifiedCount !== 1) {
    throw new Error('Publish receipt claim was lost before completion; retry shortly');
  }
}

/**
 * Drops a claim whose publish did not write anything (validation rejection or a
 * failed insert), so the engine's next retry starts from a clean slate rather
 * than waiting out the lease.
 */
export async function releasePublishClaim(claim: PublishClaim): Promise<void> {
  await ContentPublishReceipt.deleteOne({
    _id: claim.receiptId,
    claimToken: claim.claimToken,
    state: 'pending',
  });
}
