/** @jest-environment node */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest, NextResponse } from 'next/server';
import Tour from '@/lib/models/Tour';
import Destination from '@/lib/models/Destination';
import ContentTranslationRun from '@/lib/models/ContentTranslationRun';
import { verifyAdmin } from '@/lib/auth/verifyAdmin';
import { translatableLocales } from '@/lib/i18n/translationFields';
import { readTranslationRun, recordTranslationOutcome, translateAfterSave, TRANSLATION_RUN_LIMIT_MS } from '@/lib/i18n/translationRuns';
import { echoTranslator } from '@/test-support/echoTranslator';
import { pieceId } from '@/lib/i18n/translationSource';
import { refreshExpiredPricingSummaries } from '@/lib/revenue/pricingSummary';

const mockCreate = jest.fn();
jest.mock('@/lib/openai', () => ({ getOpenAIClient: () => ({ chat: { completions: { create: (...args: unknown[]) => mockCreate(...args) } } }) }));
jest.mock('@/lib/admin/adminAudit', () => ({ withAdminAudit: (handler: unknown) => handler, registerAdminAuditDetail: jest.fn() }));
jest.mock('@/lib/auth/verifyAdmin', () => ({ verifyAdmin: jest.fn() }));
jest.mock('@/lib/dbConnect', () => ({ __esModule: true, default: async () => ({ connection: mongoose.connection }) }));
jest.mock('@/lib/storefront/revalidateTourStorefront', () => ({ revalidateStorefrontContent: jest.fn(), revalidateTourStorefront: jest.fn() }));
import { GET as status } from '@/app/api/admin/translate/status/route';
import { POST as translateNow } from '@/app/api/admin/translate/route';
import { POST as stream } from '@/app/api/admin/translate/stream/route';
import { POST as createDestination } from '@/app/api/admin/destinations/route';
import { POST as createFromStaffPage } from '@/app/api/admin/tours/destinations/route';
import { PUT as saveFromTours } from '@/app/api/admin/tours/destinations/[id]/route';
import { PUT as saveDestination } from '@/app/api/admin/destinations/[id]/route';

let server: MongoMemoryServer;
beforeAll(async () => { server = await MongoMemoryServer.create(); await mongoose.connect(server.getUri('translation_runs')); }, 60_000);
afterAll(async () => { await mongoose.disconnect(); await server.stop(); }, 60_000);
beforeEach(async () => {
  await Promise.all([Tour.deleteMany({}), Destination.deleteMany({}), ContentTranslationRun.deleteMany({})]);
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.mocked(verifyAdmin).mockResolvedValue({ id: 'e', email: '', name: 'Editor', role: 'admin' });
  mockCreate.mockImplementation(echoTranslator);
});
afterEach(() => jest.restoreAllMocks());

const seed = async (model: typeof Tour | typeof Destination, extra: Record<string, unknown> = {}) => {
  const _id = new mongoose.Types.ObjectId();
  await model.collection.insertOne({ _id, name: 'Hurghada', title: 'Reef trip', slug: `s-${_id}`, description: 'Red Sea', tenantId: 'default', ...extra });
  return String(_id);
};
const titleChanged = (title: string) => ({ changed: Object.fromEntries(translatableLocales.map((locale) => [locale, [pieceId('title', title)]])), settled: {} });
const ask = async (modelType: string, id: string) => {
  const response = await status(new NextRequest(`https://example.test/api/admin/translate/status?modelType=${modelType}&id=${id}`));
  return { code: response.status, body: await response.json() };
};
const post = (body: unknown) => new NextRequest('https://example.test/x', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const settled = async (id: string, kind: 'tour' | 'destination' = 'destination') => {
  for (let i = 0; i < 100; i += 1) {
    const run = await readTranslationRun(kind, id);
    if (run && run.state !== 'running') return run;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('run never finished');
};

describe('staff can learn that automatic translation failed', () => {
  it('keeps the save and reports every language when the provider refuses', async () => {
    const id = await seed(Destination, { translations: { ar: { name: 'الغردقة' } } });
    mockCreate.mockRejectedValue(new Error('model retired'));
    const response = await saveDestination(
      new NextRequest('https://example.test/x', { method: 'PUT', body: JSON.stringify({ name: 'Hurghada', description: 'New words' }), headers: { 'content-type': 'application/json' } }),
      { params: Promise.resolve({ id }) },
    );
    expect(response.status).toBe(200);
    expect(await settled(id)).toEqual({ state: 'failed', failedLocales: [...translatableLocales] });
    const saved = await Destination.collection.findOne({ _id: new mongoose.Types.ObjectId(id) });
    expect(saved).toMatchObject({ description: 'New words', translations: { ar: { name: 'الغردقة' } } });
    expect((await ask('destination', id)).body.data.state).toBe('failed');
  });

  describe.each([['the staff page', createFromStaffPage], ['the main address', createDestination]])('a new destination made through %s', (_name, create) => {
    const fresh = { name: 'Siwa', country: 'Egypt', description: 'Oasis', image: 'https://img.test/s.jpg' };
    const make = async (extra: Record<string, unknown> = {}) => {
      const response = await create(post({ ...fresh, ...extra }));
      expect(response.status).toBe(201);
      return String((await response.json()).data._id);
    };
    const stored = (id: string) => Destination.collection.findOne({ _id: new mongoose.Types.ObjectId(id) });

    it('is translated into every language', async () => {
      const id = await make();
      expect(await settled(id)).toEqual({ state: 'done', failedLocales: [] });
      expect(Object.keys((await stored(id))?.translations ?? {}).sort()).toEqual([...translatableLocales].sort());
    });

    it('stays created and reports the failure when the provider refuses', async () => {
      mockCreate.mockRejectedValue(new Error('model retired'));
      const id = await make();
      expect(await settled(id)).toEqual({ state: 'failed', failedLocales: [...translatableLocales] });
      expect((await stored(id))?.name).toBe('Siwa');
    });

    it('keeps the words staff typed and fills in the rest', async () => {
      const id = await make({ translations: { ar: { name: 'سيوة', description: '  ' } } });
      await settled(id);
      expect((await stored(id))?.translations.ar).toMatchObject({ name: 'سيوة', description: 'ar:Oasis' });
      expect((await stored(id))?.translations.de.name).toBe('de:Siwa');
    });

    it('records no run when the destination is refused', async () => {
      await make();
      const before = await ContentTranslationRun.countDocuments();
      expect((await create(post(fresh))).status).toBe(409);
      expect((await create(post({ name: 'No text' }))).status).toBe(400);
      expect(await ContentTranslationRun.countDocuments()).toBe(before);
    });
  });

  it('follows an edit through the second address as well', async () => {
    const id = await seed(Destination);
    const response = await saveFromTours(new NextRequest('https://example.test/x', { method: 'PUT', body: JSON.stringify({ description: 'New words' }) }), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(200);
    expect(await settled(id)).toEqual({ state: 'done', failedLocales: [] });
  });

  it('names only the languages that failed', async () => {
    const id = await seed(Destination);
    mockCreate.mockImplementation(async (request: { messages: { content: string }[] }) => {
      if (request.messages.some((message) => message.content.includes('(fr)'))) throw new Error('timeout');
      return { choices: [{ message: { content: JSON.stringify({ name: 'x', description: 'y' }) } }] };
    });
    expect((await translateNow(post({ modelType: 'destination', id }))).status).toBe(200);
    expect(await readTranslationRun('destination', id)).toEqual({ state: 'failed', failedLocales: ['fr'] });
  });

  it('clears the failure once staff translate again', async () => {
    const id = await seed(Destination);
    await recordTranslationOutcome('destination', id, ['de']);
    const events = await (await stream(post({ modelType: 'destination', id }))).text();
    expect(events).toContain('locale_done');
    expect((await ask('destination', id)).body.data).toEqual({ state: 'done', failedLocales: [] });
  });

  it('treats a run the server cut off as unfinished', async () => {
    const id = await seed(Tour);
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    mockCreate.mockImplementation(async (request) => { await gate; return echoTranslator(request); });
    await translateAfterSave('tour', id, titleChanged('Reef trip'));
    expect(await readTranslationRun('tour', id)).toEqual({ state: 'running', failedLocales: [] });
    expect(await readTranslationRun('tour', id, Date.now() + TRANSLATION_RUN_LIMIT_MS + 1000)).toEqual({ state: 'failed', failedLocales: [...translatableLocales] });
    release();
    expect(await settled(id, 'tour')).toEqual({ state: 'done', failedLocales: [] });
  });

  it('lets the latest save decide when an older run finishes late', async () => {
    const id = await seed(Tour);
    let endOld = () => {};
    const gate = new Promise<void>((resolve) => { endOld = resolve; });
    mockCreate.mockImplementationOnce(async () => { await gate; throw new Error('timeout'); });
    await translateAfterSave('tour', id, titleChanged('Reef trip'));
    while (mockCreate.mock.calls.length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
    await translateAfterSave('tour', id, titleChanged('Reef trip'));
    expect(await settled(id, 'tour')).toEqual({ state: 'done', failedLocales: [] });
    endOld();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await readTranslationRun('tour', id)).toEqual({ state: 'done', failedLocales: [] });
  });

  it('still translates when the outcome cannot be recorded', async () => {
    jest.spyOn(ContentTranslationRun, 'updateOne').mockImplementation(() => { throw new Error('database busy'); });
    jest.spyOn(ContentTranslationRun, 'findOneAndUpdate').mockImplementation(() => { throw new Error('database busy'); });
    const id = await seed(Tour);
    await expect(translateAfterSave('tour', id, titleChanged('Reef trip'))).resolves.toBeUndefined();
    for (let i = 0; i < 100 && !(await Tour.collection.findOne({ _id: new mongoose.Types.ObjectId(id) }))?.translations; i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await Tour.collection.findOne({ _id: new mongoose.Types.ObjectId(id) }))?.translations.ar).toEqual({ title: 'ar:Reef trip' });
  });

  it('answers only for this site, for valid items and for permitted staff', async () => {
    const id = await seed(Tour);
    expect(await ask('tour', id)).toEqual({ code: 200, body: { success: true, data: null } });
    expect((await ask('tour', await seed(Tour, { tenantId: 'another-site' }))).code).toBe(404);
    expect((await ask('tour', 'not-an-id')).code).toBe(400);
    expect((await ask('booking', id)).code).toBe(400);
    for (const code of [401, 403]) {
      jest.mocked(verifyAdmin).mockResolvedValue(NextResponse.json({ error: 'Denied' }, { status: code }));
      expect((await ask('tour', id)).code).toBe(code);
    }
  });
});

it('the price-sync job takes this site\'s tours only', async () => {
  const waiting = { pricingSearchProjection: { status: 'pending', summaryVersion: 1, projectionToken: 't', attempts: 0 } };
  for (let n = 0; n < 5; n += 1) await seed(Tour, { tenantId: 'another-site', ...waiting });
  const ours = await seed(Tour, waiting);
  const unmarked = await seed(Tour, { tenantId: null, ...waiting });
  const previous = process.env.REVENUEPILOT_SKIP_SEARCH_SYNC;
  process.env.REVENUEPILOT_SKIP_SEARCH_SYNC = 'true';
  try {
    // A batch of two: other sites' tours used to fill it before ours were reached.
    const { results } = await refreshExpiredPricingSummaries(2);
    expect(results.map((result) => result.tourId).sort()).toEqual([ours, unmarked].sort());
  } finally {
    if (previous === undefined) delete process.env.REVENUEPILOT_SKIP_SEARCH_SYNC; else process.env.REVENUEPILOT_SKIP_SEARCH_SYNC = previous;
  }
  expect(await Tour.countDocuments({ tenantId: 'another-site', 'pricingSearchProjection.status': 'pending' })).toBe(5);
});
