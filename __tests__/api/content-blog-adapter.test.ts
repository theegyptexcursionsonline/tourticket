/**
 * Flagship Content Engine blog receiver contract.
 *
 * The database is mocked; the real idempotency helper runs against an in-memory
 * unique receipt store so claim/replay/crash recovery ordering stays observable.
 */

jest.mock('next/server', () => {
  class MockNextResponse {
    status: number;
    _data: unknown;
    headers: Headers;

    constructor(init?: { status?: number; headers?: HeadersInit }) {
      this.status = init?.status ?? 200;
      this.headers = new Headers(init?.headers);
    }

    async json() {
      return this._data;
    }

    static json(data: unknown, init?: { status?: number; headers?: HeadersInit }) {
      const response = new MockNextResponse(init);
      response._data = data;
      return response;
    }
  }

  return { NextResponse: MockNextResponse, NextRequest: jest.fn() };
});
const mockDbConnect = jest.fn().mockResolvedValue({ connection: { db: {} } });
jest.mock('@/lib/dbConnect', () => (...args: unknown[]) => mockDbConnect(...args));
jest.mock('@/lib/storefront/revalidateTourStorefront', () => ({
  revalidateStorefrontContent: jest.fn(),
}));

const receiverIndexesReady = jest.fn().mockResolvedValue(true);
jest.mock('@/lib/content/receiverIndexReadiness', () => ({
  contentReceiverIndexesReady: (...args: unknown[]) => receiverIndexesReady(...args),
}));

jest.mock('@/lib/auth/verifyContentEngine', () => ({
  verifyContentEngine: jest.fn().mockReturnValue(null),
  authenticateContentEngineMutation: jest.fn().mockReturnValue({
    ok: true,
    credential: { grantId: 'test', targets: [] },
  }),
  verifyContentEngineMutationTarget: jest.fn().mockReturnValue(null),
  verifyContentEngineTenant: jest.fn(),
}));

const blogFindOne = jest.fn();
const blogFindOneAndUpdate = jest.fn();
const blogUpdateOne = jest.fn();
const blogCreate = jest.fn();
jest.mock('@/lib/models/Blog', () => ({
  __esModule: true,
  default: {
    findOne: (...args: unknown[]) => blogFindOne(...args),
    findOneAndUpdate: (...args: unknown[]) => blogFindOneAndUpdate(...args),
    updateOne: (...args: unknown[]) => blogUpdateOne(...args),
    create: (...args: unknown[]) => blogCreate(...args),
  },
}));

const mockReceiptStore: { current: ReceiptStore | null } = { current: null };
jest.mock('@/lib/models/ContentPublishReceipt', () => ({
  __esModule: true,
  default: {
    create: (doc: never) => mockReceiptStore.current!.model.create(doc),
    findOne: (selector: never) => mockReceiptStore.current!.model.findOne(selector),
    findOneAndUpdate: (selector: never, update: never) =>
      mockReceiptStore.current!.model.findOneAndUpdate(selector, update),
    updateOne: (selector: never, update: never) =>
      mockReceiptStore.current!.model.updateOne(selector, update),
    deleteOne: (selector: never) => mockReceiptStore.current!.model.deleteOne(selector),
  },
}));

import { POST, PUT } from '@/app/api/admin/content/blog/route';
import { GET } from '@/app/api/admin/content/blog/[slug]/route';
import { revalidateStorefrontContent } from '@/lib/storefront/revalidateTourStorefront';
import { authenticateContentEngineMutation } from '@/lib/auth/verifyContentEngine';
import {
  verifyContentEngine,
  verifyContentEngineMutationTarget,
  verifyContentEngineTenant,
} from '@/lib/auth/verifyContentEngine';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { createReceiptStore, type ReceiptStore } from '@/__mocks__/contentPublishReceiptStore';

const tenantVerifier = verifyContentEngineTenant as jest.MockedFunction<
  typeof verifyContentEngineTenant
>;
const targetVerifier = verifyContentEngineMutationTarget as jest.MockedFunction<
  typeof verifyContentEngineMutationTarget
>;
const IDEMPOTENCY_KEY = '9f7d2c8a-1234-4c5d-8e9f-000000000001';
const DEFAULT_HEADERS = {
  'Idempotency-Key': IDEMPOTENCY_KEY,
  'X-Content-Engine-Receiver-Type': 'blog',
  'X-Content-Engine-Tenant': 'default',
  'X-Content-Engine-Locale': 'en',
};

const validPayload = {
  title: 'Red Sea Snorkeling Guide',
  slug: 'red-sea-snorkeling-guide',
  excerpt: 'Where to snorkel on the Red Sea coast.',
  content: 'x'.repeat(150),
  category: 'travel-tips',
  tags: ['red-sea', 'snorkeling', 'travel-guide'],
  metaTitle: 'Red Sea Snorkeling Guide',
  metaDescription: 'Plan a responsible Red Sea snorkeling trip with practical coastal guidance.',
  author: 'EEO Editorial Team',
  featuredImage: 'https://res.cloudinary.com/dm3sxllch/image/upload/example.jpg',
  readTime: 4,
  status: 'published',
  featured: false,
};

function tenantResult(input: unknown) {
  if (input === 'default') return { ok: true as const, tenantId: 'default' };
  return {
    ok: false as const,
    response: {
      status: 422,
      json: async () => ({ error: input ? 'Content tenant is not enabled' : 'Invalid tenantId' }),
    } as never,
  };
}

function request(
  body: Record<string, unknown>,
  headers: Record<string, string> = DEFAULT_HEADERS,
  injectTenant = true,
) {
  const normalized = new Map(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const requestBody = injectTenant ? { tenantId: 'default', ...body } : body;
  return {
    json: async () => requestBody,
    headers: { get: (name: string) => normalized.get(name.toLowerCase()) ?? null },
  } as never;
}

function lookupRequest(tenantId?: string) {
  const searchParams = new Map(tenantId ? [['tenantId', tenantId]] : []);
  return { nextUrl: { searchParams } } as never;
}

beforeEach(() => {
  mockDbConnect.mockReset().mockResolvedValue({ connection: { db: {} } });
  blogFindOne.mockReset();
  blogFindOneAndUpdate.mockReset();
  blogUpdateOne.mockReset().mockResolvedValue({ modifiedCount: 1 });
  blogCreate.mockReset();
  receiverIndexesReady.mockReset().mockResolvedValue(true);
  tenantVerifier.mockReset().mockImplementation(tenantResult);
  targetVerifier.mockClear();
  mockReceiptStore.current = createReceiptStore();
});

describe('draft-only receiver contract', () => {
  function admitDraft() {
    jest.mocked(authenticateContentEngineMutation).mockReturnValueOnce({ ok: true, credential: {
      grantId: 'draft-canary', targets: [{ method: 'POST', receiverType: 'blog', tenantId: 'default', locale: 'en', publicationMode: 'draft' }],
    } });
  }
  it('forces a published request into a private draft without public cache effects', async () => {
    admitDraft();
    blogFindOne.mockResolvedValue(null);
    blogCreate.mockImplementation(async doc => ({ ...doc, _id: 'draft-1', __v: 0 }));
    const response = await POST(request({ payload: validPayload, defaultLocale: 'en' }));
    expect(response.status).toBe(201);
    expect(blogCreate).toHaveBeenCalledWith(expect.objectContaining({ status: 'draft', contentEngineGrantId: 'draft-canary' }));
    expect(await response.json()).toEqual(expect.objectContaining({ status: 'draft', requiresManualPublish: true, revision: 0, publishReceiptId: expect.any(String) }));
    expect(await response.json()).not.toHaveProperty('liveUrl');
    expect(revalidateStorefrontContent).not.toHaveBeenCalled();
  });
  it('returns archived state on a create replay without recreating or publishing', async () => {
    admitDraft();
    blogFindOne.mockResolvedValue(null);
    blogCreate.mockImplementation(async doc => ({ ...doc, _id: 'draft-1', __v: 0 }));
    await POST(request({ payload: validPayload, defaultLocale: 'en' }));
    admitDraft();
    blogFindOne.mockResolvedValue({ _id: 'draft-1', slug: validPayload.slug, status: 'draft', archivedAt: new Date(), __v: 2 });
    const retry = await POST(request({ payload: validPayload, defaultLocale: 'en' }));
    expect(await retry.json()).toEqual(expect.objectContaining({ status: 'archived' }));
    expect(blogCreate).toHaveBeenCalledTimes(1);
    expect(blogFindOne).toHaveBeenLastCalledWith(expect.objectContaining({ contentEngineGrantId: 'draft-canary', contentEnginePublishReceiptId: expect.any(String) }));
  });
  it('replays current authoritative revision without rewriting the completed receipt', async () => {
    admitDraft(); blogFindOne.mockResolvedValue(null);
    blogCreate.mockImplementation(async doc => ({ ...doc, _id: 'draft-1', __v: 0 }));
    const first = await POST(request({ payload: validPayload, defaultLocale: 'en' }));
    const original = await first.json();
    admitDraft(); blogFindOne.mockResolvedValue({ _id: 'draft-1', slug: validPayload.slug, status: 'draft', __v: 3 });
    const replay = await POST(request({ payload: validPayload, defaultLocale: 'en' }));
    expect(await replay.json()).toMatchObject({ id: original.id, slug: original.slug, publishReceiptId: original.publishReceiptId, status: 'draft', requiresManualPublish: true, revision: 3 });
    expect(mockReceiptStore.current!.receipts[0].response).toEqual(original);
    expect(blogCreate).toHaveBeenCalledTimes(1);
    expect(blogFindOne).toHaveBeenLastCalledWith(expect.objectContaining({ ...DEFAULT_TENANT_FILTER, contentEnginePublishReceiptId: original.publishReceiptId, contentEngineGrantId: 'draft-canary' }));
  });
  it('supplies current revision for an immutable historical receipt that omitted it', async () => {
    admitDraft(); blogFindOne.mockResolvedValue(null);
    blogCreate.mockImplementation(async doc => ({ ...doc, _id: 'draft-1', __v: 0 }));
    await POST(request({ payload: validPayload, defaultLocale: 'en' }));
    delete mockReceiptStore.current!.receipts[0].response!.revision;
    admitDraft(); blogFindOne.mockResolvedValue({ _id: 'draft-1', slug: validPayload.slug, status: 'draft', __v: 2 });
    const replay = await POST(request({ payload: validPayload, defaultLocale: 'en' }));
    expect(await replay.json()).toMatchObject({ status: 'draft', revision: 2, requiresManualPublish: true });
    expect(mockReceiptStore.current!.receipts[0].response).not.toHaveProperty('revision');
    expect(blogCreate).toHaveBeenCalledTimes(1);
  });
  it('adopts only its receipt-owned private draft after completion response loss', async () => {
    admitDraft(); mockReceiptStore.current!.loseNextCompletion(); blogFindOne.mockResolvedValueOnce(null);
    let record: Record<string, unknown>;
    blogCreate.mockImplementation(async doc => (record = { ...doc, _id: 'draft-1', __v: 4 }));
    expect((await POST(request({ payload: validPayload, defaultLocale: 'en' }))).status).toBe(503);
    mockReceiptStore.current!.expireClaims(); admitDraft(); blogFindOne.mockImplementation(async () => record);
    const result = await POST(request({ payload: validPayload, defaultLocale: 'en' }));
    expect(result.status).toBe(201); expect(await result.json()).toMatchObject({ status: 'draft', revision: 4, requiresManualPublish: true, publishReceiptId: expect.any(String) });
    expect(blogCreate).toHaveBeenCalledTimes(1); expect(revalidateStorefrontContent).not.toHaveBeenCalled();
  });
  it.each([undefined, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])('refuses untrustworthy stored revision %s', async revision => {
    admitDraft(); blogFindOne.mockResolvedValue(null); blogCreate.mockImplementation(async doc => ({ ...doc, _id: 'draft-1', __v: 0 }));
    await POST(request({ payload: validPayload, defaultLocale: 'en' }));
    admitDraft(); blogFindOne.mockResolvedValue({ _id: 'draft-1', slug: validPayload.slug, status: 'draft', __v: revision });
    const response = await POST(request({ payload: validPayload, defaultLocale: 'en' }));
    expect(response.status).toBe(503); expect(await response.json()).not.toHaveProperty('revision'); expect(blogCreate).toHaveBeenCalledTimes(1);
  });
  it.each(['published', 'archived'])('never adopts %s content from an interrupted create', async status => {
    admitDraft(); mockReceiptStore.current!.loseNextCompletion(); blogFindOne.mockResolvedValueOnce(null);
    blogCreate.mockImplementation(async doc => ({ ...doc, _id: 'draft-1', __v: 0 }));
    await POST(request({ payload: validPayload, defaultLocale: 'en' }));
    mockReceiptStore.current!.expireClaims(); admitDraft();
    blogFindOne.mockResolvedValue({ _id: 'draft-1', slug: validPayload.slug, status: status === 'archived' ? 'draft' : status, archivedAt: status === 'archived' ? new Date() : undefined, __v: 2 });
    expect((await POST(request({ payload: validPayload, defaultLocale: 'en' }))).status).toBe(409);
    expect(blogCreate).toHaveBeenCalledTimes(1); expect(revalidateStorefrontContent).not.toHaveBeenCalled();
  });
});

it('reports an archived tombstone truthfully during slug lookup', async () => {
  blogFindOne.mockReturnValue({ select: () => ({ lean: async () => ({ _id: 'draft-1', slug: 'qa-draft', status: 'draft', archivedAt: new Date(), __v: 1 }) }) });
  const response = await GET(lookupRequest('default'), { params: Promise.resolve({ slug: 'qa-draft' }) });
  expect(await response.json()).toMatchObject({ status: 'archived', revision: 1 });
});

describe('POST /api/admin/content/blog', () => {
  it('stops before database and receipt work when the target contract fails', async () => {
    targetVerifier.mockReturnValueOnce({ status: 422 } as never);
    const response = await POST(request({ payload: validPayload }));

    expect(response.status).toBe(422);
    expect(mockDbConnect).not.toHaveBeenCalled();
    expect(blogCreate).not.toHaveBeenCalled();
    expect(mockReceiptStore.current!.receipts).toHaveLength(0);
  });

  it('rejects non-object bodies and non-string required fields', async () => {
    const nullBody = await POST({
      json: async () => null,
      headers: { get: () => null },
    } as never);
    const numericTitle = await POST(
      request({ payload: { ...validPayload, title: 42 } }),
    );

    expect(nullBody.status).toBe(400);
    expect(numericTitle.status).toBe(400);
    expect(mockDbConnect).not.toHaveBeenCalled();
    expect(blogCreate).not.toHaveBeenCalled();
  });

  it.each([
    [{ payload: validPayload }, false],
    [{ tenantId: 'makadi-bay', payload: validPayload }, true],
  ] as const)('rejects missing or non-flagship tenant before database work', async (body, injectTenant) => {
    const response = await POST(request(body, DEFAULT_HEADERS, injectTenant));
    expect(response.status).toBe(422);
    expect(receiverIndexesReady).not.toHaveBeenCalled();
    expect(blogFindOne).not.toHaveBeenCalled();
    expect(blogCreate).not.toHaveBeenCalled();
  });

  it.each([
    { ...validPayload, status: undefined },
    { ...validPayload, status: 'draft' },
    { ...validPayload, status: 'publshed' },
  ])('rejects a payload that is not explicitly published', async (payload) => {
    const response = await POST(request({ payload }));
    expect(response.status).toBe(400);
    expect(blogCreate).not.toHaveBeenCalled();
  });

  it('requires an exact UUID idempotency key before database access', async () => {
    const missing = await POST(request({ payload: validPayload }, {}));
    const malformed = await POST(
      request({ payload: validPayload }, { 'Idempotency-Key': 'not-a-uuid' }),
    );

    expect(missing.status).toBe(400);
    expect(malformed.status).toBe(400);
    expect(receiverIndexesReady).not.toHaveBeenCalled();
    expect(blogCreate).not.toHaveBeenCalled();
  });

  it('fails closed when live receiver indexes are incomplete', async () => {
    receiverIndexesReady.mockResolvedValue(false);
    const response = await POST(request({ payload: validPayload }));

    expect(response.status).toBe(503);
    expect(receiverIndexesReady).toHaveBeenCalledWith('blog', {});
    expect(mockReceiptStore.current!.receipts).toHaveLength(0);
    expect(blogCreate).not.toHaveBeenCalled();
  });

  it('returns a retryable failure when the database connection is unavailable', async () => {
    mockDbConnect.mockRejectedValueOnce(new Error('database unavailable'));

    const response = await POST(request({ payload: validPayload }));

    expect(response.status).toBe(503);
    expect(receiverIndexesReady).not.toHaveBeenCalled();
    expect(mockReceiptStore.current!.receipts).toHaveLength(0);
    expect(blogCreate).not.toHaveBeenCalled();
  });

  it('creates one canonical default-site post with receipt provenance', async () => {
    blogFindOne.mockResolvedValue(null);
    blogCreate.mockResolvedValue({ _id: 'blog-1', slug: validPayload.slug });

    const response = await POST(request({ payload: validPayload }));

    expect(response.status).toBe(201);
    expect(blogFindOne).toHaveBeenCalledWith({
      slug: validPayload.slug,
      ...DEFAULT_TENANT_FILTER,
    });
    expect(blogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'published',
        tenantId: 'default',
        contentEnginePublishReceiptId: expect.any(String),
      }),
    );
    expect(await response.json()).toEqual(expect.objectContaining({
      status: 'published',
      requiresManualPublish: false,
    }));
  });

  it('filters unsupported translations and builds the locale-correct live URL', async () => {
    blogFindOne.mockResolvedValue(null);
    blogCreate.mockResolvedValue({ _id: 'blog-de', slug: validPayload.slug });

    const response = await POST(
      request({
        payload: validPayload,
        defaultLocale: 'de',
        translations: { de: { title: 'Titel' }, it: { title: 'Titolo' } },
      }),
    );

    expect(response.status).toBe(201);
    expect(blogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        translations: expect.objectContaining({
          de: expect.objectContaining({ title: 'Titel' }),
        }),
      }),
    );
    expect(await response.json()).toEqual(
      expect.objectContaining({
        droppedLocales: ['it'],
        liveUrl: `https://egypt-excursionsonline.com/de/blog/${validPayload.slug}`,
      }),
    );
  });

  it('returns the original result without a second write when a key is replayed', async () => {
    blogFindOne.mockResolvedValue(null);
    blogCreate.mockResolvedValue({ _id: 'blog-1', slug: validPayload.slug });

    const first = await POST(request({ payload: validPayload }));
    const replay = await POST(request({ payload: validPayload }));

    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual(await first.json());
    expect(blogCreate).toHaveBeenCalledTimes(1);
  });

  it('preserves the original historical publication URL on receipt replay', async () => {
    blogFindOne.mockResolvedValue(null);
    blogCreate.mockResolvedValue({ _id: 'blog-1', slug: validPayload.slug });
    await POST(request({ payload: validPayload }));
    const legacyUrl = `https://www.egypt-excursionsonline.com/blog/${validPayload.slug}`;
    mockReceiptStore.current!.receipts[0].response!.liveUrl = legacyUrl;
    const replay = await POST(request({ payload: validPayload }));
    expect((await replay.json()).liveUrl).toBe(legacyUrl);
    expect(mockReceiptStore.current!.receipts[0].response!.liveUrl).toBe(legacyUrl);
    expect(blogCreate).toHaveBeenCalledTimes(1);
  });

  it('returns 409 when the same key is rebound to different content', async () => {
    blogFindOne.mockResolvedValue(null);
    blogCreate.mockResolvedValue({ _id: 'blog-1', slug: validPayload.slug });

    await POST(request({ payload: validPayload }));
    const response = await POST(
      request({ payload: { ...validPayload, slug: 'different-slug' } }),
    );

    expect(response.status).toBe(409);
    expect(blogCreate).toHaveBeenCalledTimes(1);
  });

  it('recovers only content carrying the exact stale receipt provenance', async () => {
    mockReceiptStore.current!.loseNextCompletion();
    blogFindOne.mockResolvedValueOnce(null);
    let committed: Record<string, unknown> | undefined;
    blogCreate.mockImplementation(async (doc: Record<string, unknown>) => {
      committed = doc;
      return { _id: 'blog-1', slug: validPayload.slug };
    });

    const interrupted = await POST(request({ payload: validPayload }));
    expect(interrupted.status).toBe(503);
    mockReceiptStore.current!.expireClaims();

    const existing = {
      _id: 'blog-1',
      slug: validPayload.slug,
      contentEnginePublishReceiptId: committed?.contentEnginePublishReceiptId,
    };
    blogFindOne
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce(existing);
    blogCreate.mockClear();

    const recovered = await POST(request({ payload: validPayload }));

    expect(recovered.status).toBe(201);
    expect(blogFindOne).toHaveBeenLastCalledWith(
      expect.objectContaining({
        contentEnginePublishReceiptId: committed?.contentEnginePublishReceiptId,
      }),
    );
    expect(blogCreate).not.toHaveBeenCalled();
  });

  it('never adopts unrelated content that occupies the slug after a stale claim', async () => {
    mockReceiptStore.current!.loseNextCompletion();
    blogFindOne.mockResolvedValueOnce(null);
    blogCreate.mockResolvedValue({ _id: 'blog-1', slug: validPayload.slug });
    await POST(request({ payload: validPayload }));
    mockReceiptStore.current!.expireClaims();

    blogFindOne
      .mockResolvedValueOnce({ _id: 'manual-post', slug: validPayload.slug })
      .mockResolvedValueOnce(null);
    blogCreate.mockClear();

    const response = await POST(request({ payload: validPayload }));

    expect(response.status).toBe(409);
    expect(blogCreate).not.toHaveBeenCalled();
    expect(mockReceiptStore.current!.receipts).toHaveLength(0);
  });

  it('releases the claim after an insert failure but retains it after response loss', async () => {
    blogFindOne.mockResolvedValue(null);
    blogCreate.mockRejectedValueOnce(new Error('insert failed'));
    const insertFailure = await POST(request({ payload: validPayload }));
    expect(insertFailure.status).toBe(503);
    expect(mockReceiptStore.current!.receipts).toHaveLength(0);

    mockReceiptStore.current = createReceiptStore();
    mockReceiptStore.current!.loseNextCompletion();
    blogCreate.mockResolvedValueOnce({ _id: 'blog-1', slug: validPayload.slug });
    const responseLoss = await POST(request({ payload: validPayload }));
    expect(responseLoss.status).toBe(503);
    expect(mockReceiptStore.current!.receipts).toHaveLength(1);
    expect(mockReceiptStore.current!.receipts[0]?.state).toBe('pending');
  });
});

describe('PUT /api/admin/content/blog', () => {
  it('rejects a non-object body before tenant or database work', async () => {
    const response = await PUT({
      json: async () => [],
      headers: { get: () => null },
    } as never);

    expect(response.status).toBe(400);
    expect(mockDbConnect).not.toHaveBeenCalled();
  });

  it('requires a UUID and explicit expected revision before database work', async () => {
    const missingKey = await PUT(request({ expectedRevision: 2, payload: validPayload }, {}));
    const missingRevision = await PUT(request({ payload: validPayload }));

    expect(missingKey.status).toBe(400);
    expect(missingRevision.status).toBe(400);
    expect(mockDbConnect).not.toHaveBeenCalled();
    expect(blogFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it('atomically updates the exact published tenant record at the expected revision', async () => {
    blogFindOneAndUpdate.mockResolvedValue({
      _id: 'blog-1',
      slug: validPayload.slug,
      __v: 3,
    });

    const response = await PUT(
      request({
        expectedRevision: 2,
        payload: validPayload,
        translations: { ar: { title: 'عنوان' }, ru: { title: 'Заголовок' } },
      }),
    );

    expect(response.status).toBe(200);
    expect(targetVerifier).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ method: 'PUT', receiverType: 'blog' }),
    );
    expect(blogFindOneAndUpdate).toHaveBeenCalledWith(
      {
        slug: validPayload.slug,
        ...DEFAULT_TENANT_FILTER,
        status: 'published',
        __v: 2,
        contentEngineUpdateReceiptId: { $exists: false },
      },
      {
        $set: expect.objectContaining({
          title: validPayload.title,
          translations: { ar: { title: 'عنوان' } },
          contentEngineUpdateReceiptId: expect.any(String),
        }),
        $inc: { __v: 1 },
      },
      { returnDocument: 'after', runValidators: true, context: 'query' },
    );
    expect(await response.json()).toEqual(expect.objectContaining({ revision: 3, droppedLocales: ['ru'], liveUrl: `https://egypt-excursionsonline.com/blog/${validPayload.slug}` }));
  });

  it('remains disabled until the exact receiver indexes are present', async () => {
    receiverIndexesReady.mockResolvedValue(false);

    const response = await PUT(request({ expectedRevision: 0, payload: validPayload }));

    expect(response.status).toBe(503);
    expect(blogFindOne).not.toHaveBeenCalled();
  });

  it('returns and replays a deterministic revision conflict without a content write', async () => {
    const select = jest.fn().mockResolvedValue({
      _id: 'blog-1',
      slug: validPayload.slug,
      status: 'published',
      __v: 4,
    });
    blogFindOneAndUpdate.mockResolvedValue(null);
    blogFindOne.mockReturnValue({ select });

    const first = await PUT(request({ expectedRevision: 2, payload: validPayload }));
    const replay = await PUT(request({ expectedRevision: 2, payload: validPayload }));

    expect(first.status).toBe(409);
    expect(replay.status).toBe(409);
    expect(await replay.json()).toEqual({
      error: 'Expected revision does not match the current blog revision',
      expectedRevision: 2,
      currentRevision: 4,
    });
    expect(blogFindOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('returns 409 when the same update key is rebound to another body', async () => {
    blogFindOneAndUpdate.mockResolvedValue({ _id: 'blog-1', slug: validPayload.slug, __v: 2 });
    await PUT(request({ expectedRevision: 1, payload: validPayload }));

    const response = await PUT(request({
      expectedRevision: 1,
      payload: { ...validPayload, title: 'A different valid title' },
    }));

    expect(response.status).toBe(409);
    expect(blogFindOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('returns 503 to a concurrent retry while only one update reaches the model', async () => {
    let finishWrite: ((value: unknown) => void) | undefined;
    blogFindOneAndUpdate.mockImplementation(() => new Promise((resolve) => {
      finishWrite = resolve;
    }));

    const firstPromise = PUT(request({ expectedRevision: 1, payload: validPayload }));
    while (!finishWrite) await Promise.resolve();
    const concurrent = await PUT(request({ expectedRevision: 1, payload: validPayload }));
    finishWrite({ _id: 'blog-1', slug: validPayload.slug, __v: 2 });
    const first = await firstPromise;

    expect(first.status).toBe(200);
    expect(concurrent.status).toBe(503);
    expect(blogFindOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('adopts a response-loss update by exact receipt marker without a second write', async () => {
    mockReceiptStore.current!.loseNextCompletion();
    blogFindOneAndUpdate.mockResolvedValue({ _id: 'blog-1', slug: validPayload.slug, __v: 2 });

    const interrupted = await PUT(request({ expectedRevision: 1, payload: validPayload }));
    expect(interrupted.status).toBe(503);
    const marker = blogFindOneAndUpdate.mock.calls[0]?.[1]?.$set?.contentEngineUpdateReceiptId;
    mockReceiptStore.current!.expireClaims();
    blogFindOne.mockResolvedValue({
      _id: 'blog-1',
      slug: validPayload.slug,
      __v: 2,
      contentEngineUpdateReceiptId: marker,
    });

    const recovered = await PUT(request({ expectedRevision: 1, payload: validPayload }));

    expect(recovered.status).toBe(200);
    expect(await recovered.json()).toEqual(expect.objectContaining({ revision: 2 }));
    expect(blogFindOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(blogFindOne).toHaveBeenCalledWith({
      ...DEFAULT_TENANT_FILTER,
      contentEngineUpdateReceiptId: marker,
    });
    expect(blogUpdateOne).toHaveBeenCalledWith(
      { _id: 'blog-1', contentEngineUpdateReceiptId: marker },
      { $unset: { contentEngineUpdateReceiptId: 1 } },
    );
  });

  it('replays a completed receipt and clears its marker after cleanup response loss', async () => {
    blogFindOneAndUpdate.mockResolvedValue({ _id: 'blog-1', slug: validPayload.slug, __v: 2 });
    blogUpdateOne
      .mockResolvedValueOnce({ modifiedCount: 0 })
      .mockResolvedValueOnce({ modifiedCount: 1 });

    const interrupted = await PUT(request({ expectedRevision: 1, payload: validPayload }));
    const replay = await PUT(request({ expectedRevision: 1, payload: validPayload }));

    expect(interrupted.status).toBe(503);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(expect.objectContaining({ revision: 2 }));
    expect(blogFindOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(blogUpdateOne).toHaveBeenLastCalledWith(
      {
        ...DEFAULT_TENANT_FILTER,
        contentEngineUpdateReceiptId: expect.any(String),
      },
      { $unset: { contentEngineUpdateReceiptId: 1 } },
    );
  });

  it('releases a receipt after a pre-commit model failure so the exact retry can proceed', async () => {
    blogFindOneAndUpdate
      .mockRejectedValueOnce(new Error('write unavailable'))
      .mockResolvedValueOnce({ _id: 'blog-1', slug: validPayload.slug, __v: 2 });

    const failed = await PUT(request({ expectedRevision: 1, payload: validPayload }));
    const retried = await PUT(request({ expectedRevision: 1, payload: validPayload }));

    expect(failed.status).toBe(503);
    expect(retried.status).toBe(200);
    expect(blogFindOneAndUpdate).toHaveBeenCalledTimes(2);
  });
});

describe('GET /api/admin/content/blog/[slug]', () => {
  it('requires the exact default tenant query parameter', async () => {
    const response = await GET(lookupRequest(), {
      params: Promise.resolve({ slug: 'some-slug' }),
    });
    expect(response.status).toBe(422);
    expect(blogFindOne).not.toHaveBeenCalled();
  });

  it('reads only the default-site namespace', async () => {
    const lean = jest.fn().mockResolvedValue({
      _id: 'blog-1',
      slug: 'some-slug',
      title: 'Title',
      status: 'published',
      __v: 7,
      updatedAt: new Date(0),
    });
    blogFindOne.mockReturnValue({ select: jest.fn().mockReturnValue({ lean }) });

    const response = await GET(lookupRequest('default'), {
      params: Promise.resolve({ slug: 'some-slug' }),
    });

    expect(response.status).toBe(200);
    expect(blogFindOne).toHaveBeenCalledWith({
      slug: 'some-slug',
      ...DEFAULT_TENANT_FILTER,
    });
    expect(await response.json()).toEqual(
      expect.objectContaining({ tenantId: null, status: 'published', revision: 7 }),
    );
  });

  it('returns a retryable response when the lookup database is unavailable', async () => {
    mockDbConnect.mockRejectedValueOnce(new Error('database unavailable'));

    const response = await GET(lookupRequest('default'), {
      params: Promise.resolve({ slug: 'some-slug' }),
    });

    expect(response.status).toBe(503);
    expect(blogFindOne).not.toHaveBeenCalled();
  });

  it('returns authoritative receipt provenance and an uncached canonical URL after editorial publication', async () => {
    const select = jest.fn().mockReturnValue({ lean: async () => ({
      _id: 'blog-1', slug: 'reviewed-guide', tenantId: 'default', status: 'published',
      __v: 8, contentEnginePublishReceiptId: 'receipt-1',
    }) });
    blogFindOne.mockReturnValue({ select });
    const previousUrl = process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.NEXT_PUBLIC_SITE_URL;
    try {
      const response = await GET(lookupRequest('default'), { params: Promise.resolve({ slug: 'reviewed-guide' }) });
      expect(select).toHaveBeenCalledWith('+contentEnginePublishReceiptId');
      expect(await response.json()).toMatchObject({
        id: 'blog-1', tenantId: 'default', locale: 'en', revision: 8,
        publishReceiptId: 'receipt-1', status: 'published',
        liveUrl: 'https://egypt-excursionsonline.com/blog/reviewed-guide',
      });
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    } finally {
      if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
      else process.env.NEXT_PUBLIC_SITE_URL = previousUrl;
    }
  });

  it.each([undefined, 'https://www.egypt-excursionsonline.com', 'https://untrusted.invalid'])('matches public canonical with conflicting legacy URL %s and ignores request hosts', async legacyUrl => {
    const previousBase = process.env.NEXT_PUBLIC_BASE_URL;
    const previousSite = process.env.NEXT_PUBLIC_SITE_URL;
    process.env.NEXT_PUBLIC_BASE_URL = 'https://egypt-excursionsonline.com///';
    if (legacyUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = legacyUrl;
    try {
      blogFindOne.mockReturnValue({ select: () => ({ lean: async () => ({ _id: 'blog-1', slug: 'reviewed-guide', status: 'published', __v: 1 }) }) });
      let isolatedGet!: typeof GET;
      let canonical!: string;
      jest.isolateModules(() => {
        isolatedGet = require('@/app/api/admin/content/blog/[slug]/route').GET;
        canonical = require('@/lib/i18n/seoAlternates').metadataAlternates('en', '/blog/reviewed-guide').canonical;
      });
      const req = { headers: new Headers({ host: 'untrusted.invalid', 'x-forwarded-host': 'untrusted.invalid' }), nextUrl: new URL('https://untrusted.invalid/api/admin/content/blog/reviewed-guide?tenantId=default&locale=de') };
      const response = await isolatedGet(req as never, { params: Promise.resolve({ slug: 'reviewed-guide' }) });
      expect(response.status).toBe(200);
      expect((await response.json()).liveUrl).toBe(canonical);
      expect(canonical).toBe('https://egypt-excursionsonline.com/blog/reviewed-guide');
    } finally {
      if (previousBase === undefined) delete process.env.NEXT_PUBLIC_BASE_URL; else process.env.NEXT_PUBLIC_BASE_URL = previousBase;
      if (previousSite === undefined) delete process.env.NEXT_PUBLIC_SITE_URL; else process.env.NEXT_PUBLIC_SITE_URL = previousSite;
    }
  });

  it.each([
    { status: 'draft' }, { status: 'scheduled' },
    { status: 'published', archivedAt: new Date(0) },
  ])('does not advertise a live URL for an unpublished or archived record: %j', async state => {
    blogFindOne.mockReturnValue({ select: () => ({ lean: async () => ({
      _id: 'blog-1', slug: 'private-guide', tenantId: 'default', __v: 2,
      contentEnginePublishReceiptId: 'receipt-1', ...state,
    }) }) });
    const response = await GET(lookupRequest('default'), { params: Promise.resolve({ slug: 'private-guide' }) });
    expect(await response.json()).not.toHaveProperty('liveUrl');
  });

  it('does not manufacture receipt evidence for manually created content', async () => {
    blogFindOne.mockReturnValue({ select: () => ({ lean: async () => ({
      _id: 'blog-1', slug: 'manual-guide', status: 'published', __v: 0,
    }) }) });
    const response = await GET(lookupRequest('default'), { params: Promise.resolve({ slug: 'manual-guide' }) });
    expect(await response.json()).toMatchObject({ publishReceiptId: null });
  });

  it('denies a foreign tenant before selecting private provenance', async () => {
    const response = await GET(lookupRequest('foreign'), { params: Promise.resolve({ slug: 'private-guide' }) });
    expect(response.status).toBe(422);
    expect(blogFindOne).not.toHaveBeenCalled();
  });

  it('denies unauthenticated reads before database access', async () => {
    jest.mocked(verifyContentEngine).mockReturnValueOnce({ status: 401 } as never);
    const response = await GET(lookupRequest('default'), { params: Promise.resolve({ slug: 'private-guide' }) });
    expect(response.status).toBe(401);
    expect(mockDbConnect).not.toHaveBeenCalled();
  });

  it('returns not found without publication evidence when the record is absent', async () => {
    blogFindOne.mockReturnValue({ select: () => ({ lean: async () => null }) });
    const response = await GET(lookupRequest('default'), { params: Promise.resolve({ slug: 'missing' }) });
    expect(response.status).toBe(404);
    expect(await response.json()).not.toHaveProperty('publishReceiptId');
  });
});
