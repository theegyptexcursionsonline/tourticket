/** @jest-environment node */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

// 28 Dec 2026: the database is 0.12 s away from the servers that draw the pages, and a trip page
// waited for it eight times in a row. It now reads side by side. Nothing is kept between two
// visits, so a changed price, closed day or translation is on the very next page.
jest.mock('@/components/Header2', () => () => null);
jest.mock('@/components/Footer', () => () => null);
jest.mock('@/app/[locale]/[slug]/TourDetailClientPage', () => function Page() { return null; });
jest.mock('@/components/seo/ContextualDiscoveryLinks', () => () => null);

import Tour from '@/lib/models/Tour';
import Destination from '@/lib/models/Destination';
import Category from '@/lib/models/Category';
import Review from '@/lib/models/Review';
import StopSale from '@/lib/models/StopSale';
import { decideForSegment } from '@/lib/content/resolveContentBySlug';
import { getTourMetadata, renderTourDetail } from '@/app/[locale]/[slug]/TourDetailContent';

let server: MongoMemoryServer;
const id = () => new mongoose.Types.ObjectId();
const [city, hidden, foreign, sea, land, trip, other] = Array.from({ length: 7 }, id);
const day = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
const env = { ...process.env };
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri('trip');
  await mongoose.connect(process.env.MONGODB_URI);
}, 60_000);
afterAll(async () => { await mongoose.disconnect(); await server?.stop(); process.env = env; }, 60_000);
beforeEach(async () => {
  for (const model of [Tour, Destination, Category, Review, StopSale]) await model.collection.deleteMany({});
  const word = (ar: string) => ({ ar: { name: ar }, fr: { name: 'FRENCH' } });
  await Destination.collection.insertMany([
    { _id: city, name: 'Cairo', slug: 'cairo', isPublished: true, translations: word('القاهرة') },
    { _id: hidden, name: 'Hidden', slug: 'hidden', isPublished: false },
    { _id: foreign, name: 'Foreign', slug: 'foreign', isPublished: true, tenantId: 'luxor-excursions' },
  ] as never);
  await Category.collection.insertMany([
    { _id: sea, name: 'Sea', slug: 'sea', isPublished: true, translations: word('بحر') },
    { _id: land, name: 'Land', slug: 'land', isPublished: true, archivedAt: new Date() },
  ] as never);
  const tour = (_id: unknown, slug: string, extra = {}) => ({
    _id, slug, title: `Trip ${slug}`, description: 'A day', urlType: 'direct', isPublished: true, discountPrice: 50, destination: city, category: [land, sea],
    bookingOptions: [{ type: 'Per Person', label: 'Shared', price: 50 }], translations: { ar: { title: 'رحلة' }, de: { title: 'Ausflug mit Schnorcheln' }, fr: { title: 'FRENCH' } }, ...extra,
  });
  await Tour.collection.insertMany([tour(trip, 'nile'), tour(other, 'reef', { destination: hidden, tenantId: 'default' }), tour(id(), 'elsewhere', { tenantId: 'luxor-excursions' }), tour(id(), 'draft', { isPublished: false })] as never);
  await Review.collection.insertOne({ tour: trip, rating: 5, comment: 'Good', userName: 'Amal', userEmail: 'guest@example.test', verified: true } as never);
});
afterEach(() => jest.restoreAllMocks());

type Shown = { tour: Record<string, never>; relatedTours: Record<string, never>[]; initialReviews: unknown[]; initialStopSaleDates: Record<string, { status: string }> };
const page = async (slug: string, locale: string) => {
  const tree = await renderTourDetail(slug, locale) as unknown as { props: { children: { props: Record<string, unknown> }[] } } | null;
  const holder = tree?.props.children.find((child) => child?.props?.['data-page-type'] === 'tour');
  return holder ? (holder.props.children as { props: Shown }).props : null;
};

it('shows a changed price, closed day and translation on the very next visit', async () => {
  expect((await page('nile', 'ar'))!).toMatchObject({ tour: { title: 'رحلة', bookingOptions: [{ price: 50 }] }, initialStopSaleDates: {} });
  await Tour.collection.updateOne({ _id: trip }, { $set: { 'bookingOptions.0.price': 77, 'translations.ar.title': 'رحلة جديدة' } });
  await StopSale.collection.insertOne({ tourId: trip, optionIds: [], startDate: new Date(`${day}T00:00:00Z`), endDate: new Date(`${day}T00:00:00Z`) } as never);
  const next = (await page('nile', 'ar'))!;
  expect(next).toMatchObject({ tour: { title: 'رحلة جديدة', bookingOptions: [{ price: 77 }] } });
  expect(Object.values(next.initialStopSaleDates)).toEqual([expect.objectContaining({ status: 'full' })]);
});

it('joins the city and categories as before: only public ones of this site, in the trip\'s own order', async () => {
  const { tour, relatedTours, initialReviews } = (await page('nile', 'ar'))!;
  expect(tour).toMatchObject({ destination: { name: 'القاهرة', slug: 'cairo' }, category: [{ name: 'بحر', slug: 'sea' }] });
  expect(relatedTours.map(({ slug }) => slug)).toEqual(['reef']);
  expect(JSON.stringify([tour, relatedTours, initialReviews])).not.toMatch(/FRENCH|guest@/);
  expect((await page('reef', 'en'))!.tour.destination).toBeNull();
  expect(await page('draft', 'en')).toBeNull();
  expect(await page('elsewhere', 'en')).toBeNull();
  await Tour.collection.updateOne({ _id: trip }, { $set: { destination: foreign } });
  expect((await page('nile', 'en'))!.tour.destination).toBeNull();
});

it('asks the database for joins nowhere, and answers in every language', async () => {
  const populate = jest.spyOn(mongoose.Query.prototype, 'populate');
  for (const locale of ['en', 'ar', 'de', 'fr', 'es']) {
    expect(await decideForSegment('nile', '', locale)).toMatchObject({ action: 'render', match: { type: 'tour', citySlug: 'cairo' } });
    expect((await page('nile', locale))!.tour.slug).toBe('nile');
    expect(await getTourMetadata('nile', locale, '/nile')).toBeTruthy();
  }
  expect(populate).not.toHaveBeenCalled();
});

it('a failed read is an error, never an empty or half page', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(Destination, 'find').mockImplementation((() => { throw new Error('away'); }) as never);
  await expect(renderTourDetail('nile', 'en')).rejects.toThrow('away');
});
