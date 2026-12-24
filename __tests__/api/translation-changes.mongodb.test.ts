/** @jest-environment node */
// An edit translates only the English that changed. Everything else, words
// staff corrected by hand included, keeps the translation it has.
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import Tour from '@/lib/models/Tour';
import Destination from '@/lib/models/Destination';
import ContentTranslationRun from '@/lib/models/ContentTranslationRun';
import { translatableLocales } from '@/lib/i18n/translationFields';
import { readTranslationRun } from '@/lib/i18n/translationRuns';
import { askedFor, echoTranslator } from '@/test-support/echoTranslator';

const mockCreate = jest.fn();
const staff = { id: 'e', email: '', name: 'Editor', role: 'admin' };
jest.mock('@/lib/openai', () => ({ getOpenAIClient: () => ({ chat: { completions: { create: (...args: unknown[]) => mockCreate(...args) } } }) }));
jest.mock('@/lib/admin/adminAudit', () => ({ withAdminAudit: (handler: unknown) => handler, registerAdminAuditDetail: jest.fn() }));
jest.mock('@/lib/auth/verifyAdmin', () => ({ verifyAdmin: jest.fn(async () => staff) }));
jest.mock('@/lib/auth/adminAuth', () => ({ requireAdminAuth: jest.fn(async () => staff) }));
jest.mock('@/lib/dbConnect', () => ({ __esModule: true, default: async () => ({ connection: mongoose.connection }) }));
jest.mock('@/lib/algolia', () => ({ syncTourToAlgolia: jest.fn(), deleteTourFromAlgolia: jest.fn() }));
jest.mock('@/lib/revenue/pricingSummary', () => ({ refreshTourPricingSummary: jest.fn().mockResolvedValue(null) }));
jest.mock('@/lib/storefront/revalidateTourStorefront', () => ({ revalidateStorefrontContent: jest.fn(), revalidateTourStorefront: jest.fn() }));
import { PUT as putTour } from '@/app/api/admin/tours/[id]/route';
import { PUT as putOption } from '@/app/api/tours/[tourId]/booking-options/route';
import { PUT as putDestination } from '@/app/api/admin/destinations/[id]/route';
import { PUT as putFromTours } from '@/app/api/admin/tours/destinations/[id]/route';
import { POST as createDestination } from '@/app/api/admin/tours/destinations/route';

let server: MongoMemoryServer;
beforeAll(async () => { server = await MongoMemoryServer.create(); await mongoose.connect(server.getUri('translation_changes')); }, 60_000);
afterAll(async () => { await mongoose.disconnect(); await server.stop(); }, 60_000);
beforeEach(async () => {
  await Promise.all([Tour.deleteMany({}), Destination.deleteMany({}), ContentTranslationRun.deleteMany({})]);
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  mockCreate.mockReset().mockImplementation(echoTranslator);
});
afterEach(() => jest.restoreAllMocks());

type Bucket = Record<string, unknown>;
const forAll = (bucket: (locale: string) => Bucket) => Object.fromEntries(translatableLocales.map((locale) => [locale, bucket(locale)]));
const english = {
  title: 'Reef trip', description: 'Snorkel all day on the reef', duration: '8 hours', metaTitle: 'Reef', metaDescription: 'Reef day',
  highlights: ['Coral', 'Lunch', 'Guide'],
  itinerary: [
    { title: 'Pickup', description: 'From your hotel', location: 'Hurghada', includes: ['Transfer', 'Water'] },
    { title: 'Reef', description: 'Two stops', location: 'Hurghada' },
  ],
  faq: [{ question: 'Is lunch included?', answer: 'Yes, on the boat' }, { question: 'Can children join?', answer: 'From six years' }],
  bookingOptions: [{ label: 'Shared boat', type: 'Per Person', price: 40, timeSlots: [{ time: '09:00', price: 40 }] }],
  imageMetadata: [{ url: 'https://img.test/a.jpg', alt: 'Reef' }, { url: 'https://img.test/b.jpg', alt: 'Boat' }],
  availability: { type: 'daily', slots: [{ time: '09:00', capacity: 10 }], availableDays: [1] },
};
// Marked "hand" so that anything the translator touches is plain to see.
const byHand = (locale: string): Bucket => {
  const hand = (text: string) => `${locale} hand ${text}`;
  return {
    title: hand('title'), description: hand('description'), duration: hand('duration'), metaTitle: hand('metaTitle'), metaDescription: hand('metaDescription'),
    highlights: ['Coral', 'Lunch', 'Guide'].map(hand),
    itinerary: [
      { title: hand('Pickup'), description: hand('hotel'), location: hand('H1'), includes: [hand('Transfer'), hand('Water')] },
      { title: hand('Reef'), description: hand('stops'), location: hand('H2') },
    ],
    faq: [{ question: hand('lunch?'), answer: hand('Yes') }, { question: hand('children?'), answer: hand('six') }],
    bookingOptions: [{ label: hand('boat') }],
    imageMetadata: [{ url: 'https://img.test/a.jpg', alt: hand('Reef alt') }, { url: 'https://img.test/b.jpg', alt: hand('Boat alt') }],
  };
};

const seedTour = async (extra: Bucket = {}) => {
  const _id = new mongoose.Types.ObjectId();
  await Tour.collection.insertOne({ _id, slug: `s-${_id}`, tenantId: 'default', isPublished: false, updatedAt: new Date('2026-12-01'), ...english, translations: forAll(byHand), ...extra });
  return String(_id);
};
const stored = async (id: string, model: typeof Tour | typeof Destination = Tour) =>
  JSON.parse(JSON.stringify((await model.collection.findOne({ _id: new mongoose.Types.ObjectId(id) }))!.translations ?? {})) as Record<string, Record<string, never>>;
const put = (body: unknown) => new NextRequest('https://example.test/x', { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const saveTour = async (id: string, body: Bucket) => {
  const response = await putTour(put(body), { params: Promise.resolve({ id }) });
  expect({ status: response.status, error: (await response.json()).error }).toEqual({ status: 200, error: undefined });
};
const settled = async (id: string, kind: 'tour' | 'destination' = 'tour') => {
  for (let i = 0; i < 150; i += 1) {
    const run = await readTranslationRun(kind, id);
    if (run && run.state !== 'running') return run;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('run never finished');
};
const DONE = { state: 'done', failedLocales: [] };
const FAILED = { state: 'failed', failedLocales: [...translatableLocales] };
const asked = (locale = 'ar') => Object.assign({}, ...mockCreate.mock.calls.map(([request]) => askedFor(request)).filter((call) => call.locale === locale).map((call) => call.content));
// Everything a full save of the form sends.
const form = { ...english, image: 'https://img.test/a.jpg', discountPrice: 40, destination: String(new mongoose.Types.ObjectId()), category: [String(new mongoose.Types.ObjectId())] };
jest.mock('@/lib/admin/tourTaxonomyOwnership', () => ({ TourTaxonomyOwnershipError: class extends Error {}, validateTourTaxonomyOwnership: jest.fn().mockResolvedValue(undefined) }));

describe('an edit of a tour', () => {
  it('asks for nothing and changes no translation when the English is the same', async () => {
    const id = await seedTour();
    await saveTour(id, { ...form, isFeatured: true, translations: forAll(byHand), translationsBase: forAll(byHand) });
    await saveTour(id, { destination: form.destination });
    expect(await settled(id)).toEqual(DONE);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(await stored(id)).toEqual(forAll(byHand));
  });

  it('translates one changed text and leaves every other one alone', async () => {
    const id = await seedTour();
    await saveTour(id, { ...form, title: 'Reef and wreck trip', translations: forAll(byHand), translationsBase: forAll(byHand) });
    expect(await settled(id)).toEqual(DONE);
    expect(mockCreate).toHaveBeenCalledTimes(translatableLocales.length);
    expect(asked()).toEqual({ title: 'Reef and wreck trip' });
    expect(await stored(id)).toEqual(forAll((locale) => ({ ...byHand(locale), title: `${locale}:Reef and wreck trip` })));
  });

  it('goes line by line inside lists, itinerary stops, questions, options and pictures', async () => {
    const id = await seedTour();
    await saveTour(id, {
      ...form,
      highlights: ['Coral', 'Hot lunch', 'Guide'],
      itinerary: [{ ...english.itinerary[0], includes: ['Transfer', 'Cold water'] }, { ...english.itinerary[1], description: 'Three stops' }],
      faq: [english.faq[0], { question: 'Can children join?', answer: 'From four years' }],
      bookingOptions: [{ ...english.bookingOptions[0], label: 'Small boat' }],
      imageMetadata: [english.imageMetadata[0], { url: 'https://img.test/b.jpg', alt: 'White boat' }],
    });
    expect(await settled(id)).toEqual(DONE);
    expect(asked()).toEqual({
      highlights: ['Hot lunch'],
      itinerary: [{ includes: ['Cold water'] }, { description: 'Three stops' }],
      faq: [{ answer: 'From four years' }],
      bookingOptions: [{ label: 'Small boat' }],
      imageMetadata: [{ url: 'https://img.test/b.jpg', alt: 'White boat' }],
    });
    const { ar } = await stored(id);
    const hand = byHand('ar') as Record<string, never[]>;
    expect(ar).toEqual({
      ...hand,
      highlights: ['ar hand Coral', 'ar:Hot lunch', 'ar hand Guide'],
      itinerary: [{ ...hand.itinerary[0] as object, includes: ['ar hand Transfer', 'ar:Cold water'] }, { ...hand.itinerary[1] as object, description: 'ar:Three stops', includes: [] }],
      faq: [hand.faq[0], { question: 'ar hand children?', answer: 'ar:From four years' }],
      bookingOptions: [{ label: 'ar:Small boat' }],
      imageMetadata: [hand.imageMetadata[0], { url: 'https://img.test/b.jpg', alt: 'ar:White boat' }],
    });
  });

  it('moves translations along with reordered, added and removed items', async () => {
    const id = await seedTour();
    await saveTour(id, {
      ...form,
      highlights: ['Guide', 'Coral', 'Lunch'],
      itinerary: [english.itinerary[1], english.itinerary[0]],
      faq: [english.faq[1]],
      imageMetadata: [english.imageMetadata[1], english.imageMetadata[0]],
      translations: forAll(byHand),
      translationsBase: forAll(byHand),
    });
    expect(await settled(id)).toEqual(DONE);
    expect(mockCreate).not.toHaveBeenCalled();
    const hand = byHand('de') as Record<string, never[]>;
    expect((await stored(id)).de).toMatchObject({
      highlights: ['de hand Guide', 'de hand Coral', 'de hand Lunch'], itinerary: [hand.itinerary[1], hand.itinerary[0]], faq: [hand.faq[1]],
    });

    await saveTour(id, { ...form, highlights: ['Guide', 'Night dive', 'Coral', 'Lunch'], itinerary: [english.itinerary[1], { title: 'Break', description: 'Tea and fruit' }, english.itinerary[0]] });
    await settled(id);
    expect(asked('de')).toEqual({ highlights: ['Night dive'], itinerary: [{ title: 'Break', description: 'Tea and fruit' }] , faq: [{ question: 'Is lunch included?', answer: 'Yes, on the boat' }] });
    expect((await stored(id)).de).toMatchObject({
      highlights: ['de hand Guide', 'de:Night dive', 'de hand Coral', 'de hand Lunch'],
      itinerary: [hand.itinerary[1], { title: 'de:Break', description: 'de:Tea and fruit' }, hand.itinerary[0]],
    });
  });

  it('removes the translation of a text or list that was emptied', async () => {
    const id = await seedTour({ mealInfo: 'Buffet', translations: forAll((locale) => ({ ...byHand(locale), mealInfo: 'hand meal' })) });
    await saveTour(id, { ...form, mealInfo: '', highlights: [] });
    expect((await stored(id)).ar).toMatchObject({ mealInfo: '', highlights: [] });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('keeps the words staff typed in the same save, in that language only', async () => {
    const id = await seedTour();
    const typed = forAll(byHand);
    typed.ar = { ...typed.ar, title: 'typed title', highlights: ['ar hand Coral', 'typed lunch', 'ar hand Guide'], faq: [{ question: 'typed question', answer: 'ar hand Yes' }, (typed.ar.faq as unknown[])[1]] };
    await saveTour(id, { ...form, title: 'Wreck trip', highlights: ['Coral', 'Hot lunch', 'Guide'], faq: [{ question: 'Is lunch free?', answer: 'Yes, on the boat' }, english.faq[1]], translations: typed, translationsBase: forAll(byHand) });
    expect(await settled(id)).toEqual(DONE);
    expect(asked('ar')).toEqual({});
    const now = await stored(id);
    expect(now.ar).toEqual(typed.ar);
    expect(now.fr).toMatchObject({ title: 'fr:Wreck trip', highlights: ['fr hand Coral', 'fr:Hot lunch', 'fr hand Guide'] });
    expect((now.fr.faq as unknown[])[0]).toEqual({ question: 'fr:Is lunch free?', answer: 'fr hand Yes' });
  });

  it('keeps the old wording and tells staff when translation fails, then finishes on the next save', async () => {
    const id = await seedTour();
    mockCreate.mockRejectedValue(new Error('model retired'));
    await saveTour(id, { ...form, title: 'Wreck trip', highlights: ['Coral', 'Hot lunch', 'Guide'] });
    expect(await settled(id)).toEqual(FAILED);
    expect(await stored(id)).toEqual(forAll(byHand));

    mockCreate.mockReset().mockImplementation(echoTranslator);
    await saveTour(id, { ...form, title: 'Wreck trip', highlights: ['Coral', 'Hot lunch', 'Guide'], isFeatured: true });
    expect(await settled(id)).toEqual(DONE);
    expect(asked()).toEqual({ title: 'Wreck trip', highlights: ['Hot lunch'] });
    expect((await stored(id)).es).toMatchObject({ title: 'es:Wreck trip', highlights: ['es hand Coral', 'es:Hot lunch', 'es hand Guide'], description: 'es hand description' });
  });

  it('keeps what did arrive when only part of the answer is usable', async () => {
    const id = await seedTour();
    mockCreate.mockImplementation(async (request) => {
      const { locale, content } = askedFor(request);
      return locale === 'de' && content.highlights ? { choices: [{ message: { content: JSON.stringify({ title: 'de:Wreck', highlights: ['only one'] }) } }] } : echoTranslator(request);
    });
    await saveTour(id, { ...form, title: 'Wreck', highlights: ['Fish', 'Hot lunch', 'Guide'] });
    expect(await settled(id)).toEqual({ state: 'failed', failedLocales: ['de'] });
    const now = await stored(id);
    expect(now.de).toMatchObject({ title: 'de:Wreck', highlights: ['de hand Coral', 'de hand Lunch', 'de hand Guide'] });
    expect(now.ar).toMatchObject({ title: 'ar:Wreck', highlights: ['ar:Fish', 'ar:Hot lunch', 'ar hand Guide'] });
  });

  it('refuses the save, storing nothing, while the item keeps changing underneath', async () => {
    const id = await seedTour();
    const spy = jest.spyOn(Tour, 'findOneAndUpdate').mockResolvedValue(null as never);
    const response = await putTour(put({ ...form, title: 'Wreck' }), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(409);
    spy.mockRestore();
    expect((await Tour.collection.findOne({ _id: new mongoose.Types.ObjectId(id) }))!.title).toBe('Reef trip');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('translates a language that was never translated, and only that one', async () => {
    const id = await seedTour({ translations: { ...forAll(byHand), es: {} } });
    await saveTour(id, { isFeatured: true });
    expect(await settled(id)).toEqual(DONE);
    expect(asked('ar')).toEqual({});
    expect((await stored(id)).es).toMatchObject({ title: 'es:Reef trip', highlights: ['es:Coral', 'es:Lunch', 'es:Guide'] });
  });

  it('picks up an option that was renamed on its own when the tour is next saved', async () => {
    const id = await seedTour({ image: form.image, discountPrice: 40, price: 40, destination: new mongoose.Types.ObjectId(), category: [new mongoose.Types.ObjectId()] });
    const option = { ...english.bookingOptions[0], label: 'Small boat' };
    const response = await putOption(put({ index: 0, option }), { params: Promise.resolve({ tourId: id }) });
    expect(response.status).toBe(200);
    expect(mockCreate).not.toHaveBeenCalled();
    await saveTour(id, { isFeatured: true });
    expect(await settled(id)).toEqual(DONE);
    expect(asked()).toEqual({ bookingOptions: [{ label: 'Small boat' }] });
    expect((await stored(id)).ar.bookingOptions).toEqual([{ label: 'ar:Small boat' }]);
  });
});

describe('two quick saves in a row', () => {
  const held = () => {
    let open = () => {};
    const gate = new Promise<void>((resolve) => { open = resolve; });
    mockCreate.mockImplementation(async (request) => { await gate; return echoTranslator(request); });
    return () => { mockCreate.mockImplementation(echoTranslator); open(); };
  };
  const quiet = async (id: string) => { await settled(id); await new Promise((resolve) => setTimeout(resolve, 150)); return stored(id); };

  it('does not take the form\'s older words for something staff typed', async () => {
    const id = await seedTour();
    await saveTour(id, { ...form, title: 'Wreck trip', translations: forAll(byHand), translationsBase: forAll(byHand) });
    await settled(id);
    // The same open form saves again and still carries the words it loaded.
    await saveTour(id, { ...form, title: 'Wreck trip', description: 'New words about the reef', translations: forAll(byHand), translationsBase: forAll(byHand) });
    expect((await quiet(id)).ar).toMatchObject({ title: 'ar:Wreck trip', description: 'ar:New words about the reef' });
  });

  it('ends with the translation of the last English', async () => {
    const id = await seedTour();
    const release = held();
    await saveTour(id, { ...form, title: 'First' });
    await saveTour(id, { ...form, title: 'Second', highlights: ['Guide', 'Coral', 'Fish'] });
    release();
    expect((await quiet(id)).ar).toMatchObject({ title: 'ar:Second', highlights: ['ar hand Guide', 'ar hand Coral', 'ar:Fish'] });
    expect(await settled(id)).toEqual(DONE);
  });

  it('lets words typed in the second save win over the first one still running', async () => {
    const id = await seedTour();
    const release = held();
    await saveTour(id, { ...form, title: 'First', translations: forAll(byHand), translationsBase: forAll(byHand) });
    const typed = { ...forAll(byHand), ar: { ...byHand('ar'), title: 'typed after' } };
    await saveTour(id, { ...form, title: 'First', translations: typed, translationsBase: forAll(byHand) });
    release();
    const now = await quiet(id);
    expect(now.ar.title).toBe('typed after');
    expect(now.fr.title).toBe('fr:First');
  });

  it('stores both when the saves arrive at the same moment', async () => {
    const id = await seedTour();
    await Promise.all([saveTour(id, { mealInfo: 'Buffet' }), saveTour(id, { tipPolicy: 'Optional' })]);
    expect((await quiet(id)).ar).toMatchObject({ mealInfo: 'ar:Buffet', tipPolicy: 'ar:Optional', title: 'ar hand title' });
    expect(await settled(id)).toEqual(DONE);
  });
});

describe('an edit of a destination', () => {
  const place = {
    name: 'Siwa', country: 'Egypt', description: 'Oasis', image: 'https://img.test/s.jpg', highlights: ['Springs', 'Palms'],
    averageTemperature: { summer: '38', winter: '18' },
    faqs: [{ question: 'How far?', answer: 'Nine hours' }, { question: 'Cash?', answer: 'Yes' }],
    travelTips: [{ title: 'Sun', content: 'Bring a hat' }],
  };
  const words = (locale: string): Bucket => ({
    name: `${locale} hand name`, description: `${locale} hand description`, country: `${locale} hand country`, highlights: [`${locale} hand Springs`, `${locale} hand Palms`], summerTemperature: `${locale} hand 38`, winterTemperature: `${locale} hand 18`,
    faqs: [{ question: `${locale} hand far`, answer: `${locale} hand nine` }, { question: `${locale} hand cash`, answer: `${locale} hand yes` }],
    travelTips: [{ title: `${locale} hand sun`, content: `${locale} hand hat` }],
  });
  const seed = async () => {
    const _id = new mongoose.Types.ObjectId();
    await Destination.collection.insertOne({ _id, slug: `d-${_id}`, tenantId: 'default', updatedAt: new Date('2026-12-01'), metaTitle: 'm', metaDescription: 'd', ...place, translations: forAll((locale) => ({ ...words(locale), metaTitle: 'mt', metaDescription: 'md' })) });
    return String(_id);
  };

  it.each([['its own address', putDestination], ['the tours address', putFromTours]])('through %s translates the change alone', async (_name, save) => {
    const id = await seed();
    const response = await save(put({
      ...place,
      averageTemperature: { summer: '40', winter: '18' },
      highlights: ['Palms', 'Springs'],
      faqs: [place.faqs[1], { question: 'How far?', answer: 'Ten hours' }],
      translations: { ar: { ...words('ar'), description: 'typed' } },
      translationsBase: { ar: words('ar') },
    }), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(200);
    expect(await settled(id, 'destination')).toEqual(DONE);
    expect(asked()).toEqual({ summerTemperature: '40', faqs: [{ answer: 'Ten hours' }] });
    const now = await stored(id, Destination);
    expect(now.ar).toMatchObject({
      name: 'ar hand name', description: 'typed', highlights: ['ar hand Palms', 'ar hand Springs'], summerTemperature: 'ar:40', winterTemperature: 'ar hand 18',
      faqs: [{ question: 'ar hand cash', answer: 'ar hand yes' }, { question: 'ar hand far', answer: 'ar:Ten hours' }],
    });
    expect(now.de).toMatchObject({ description: 'de hand description' });
  });

  it('created and corrected at once keeps the correction', async () => {
    let open = () => {};
    const gate = new Promise<void>((resolve) => { open = resolve; });
    mockCreate.mockImplementation(async (request) => { await gate; return echoTranslator(request); });
    const response = await createDestination(new NextRequest('https://example.test/x', { method: 'POST', body: JSON.stringify(place) }));
    const id = String((await response.json()).data._id);
    await putDestination(put({ ...place, translations: { ar: { name: 'typed name' } }, translationsBase: {} }), { params: Promise.resolve({ id }) });
    open();
    expect(await settled(id, 'destination')).toEqual(DONE);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect((await stored(id, Destination)).ar).toMatchObject({ name: 'typed name', description: 'ar:Oasis', highlights: ['ar:Springs', 'ar:Palms'] });
  });
});
