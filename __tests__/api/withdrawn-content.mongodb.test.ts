/** @jest-environment node */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

// #3325, 28 Dec 2026: on the tour sites a place that staff had taken offline stayed on seven trips
// and led to "not found". And the search box offered a withdrawn test trip and twenty old articles.
jest.mock('next/cache', () => ({ unstable_cache: (read: unknown) => read, revalidateTag: jest.fn(), revalidatePath: jest.fn() }));

import Tour from '@/lib/models/Tour';
import Destination from '@/lib/models/Destination';
import Category from '@/lib/models/Category';
import Blog from '@/lib/models/Blog';
import { GET as publicTours } from '@/app/api/tours/public/route';
import { GET as listTours } from '@/app/api/tours/list/route';
import { GET as catalogue } from '@/app/api/catalogue/export/route';
import { GET as onSale } from '@/app/api/search/on-sale/route';
import { GET as panel } from '@/app/api/tours/[tourId]/panel/route';

let server: MongoMemoryServer;
const [open, gone, dayTrip, oldKind, atOpen, atGone, withdrawn, foreign, article, draft] =
  Array.from({ length: 10 }, () => new mongoose.Types.ObjectId());
const env = { ...process.env };
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri('withdrawn');
  await mongoose.connect(process.env.MONGODB_URI);
  await Destination.collection.insertMany([
    { _id: open, name: 'Cairo', slug: 'cairo', isPublished: true, translations: { ar: { name: 'القاهرة' } } },
    { _id: gone, name: 'Test: Pyramids', slug: 'test-pyramids', isPublished: false, archivedAt: new Date() },
  ] as never);
  await Category.collection.insertMany([
    { _id: dayTrip, name: 'Day trips', slug: 'day-trips', isPublished: true },
    { _id: oldKind, name: 'Test: Old kind', slug: 'old-kind', isPublished: false, archivedAt: new Date() },
  ] as never);
  const tour = (_id: unknown, slug: string, destination: unknown, extra = {}) => ({
    _id, slug, title: `Trip ${slug}`, description: 'A day', image: '/t.jpg', urlType: 'direct', isPublished: true, discountPrice: 90, destination,
    category: [oldKind, dayTrip], bookingOptions: [{ type: 'Per Person', label: 'Shared', price: 50, pricingKey: 'k1' }],
    addOns: [{ name: 'Lunch', price: 10 }], availability: { type: 'daily', availableDays: [1], slots: [{ time: '08:00', capacity: 5 }] },
    itinerary: [{ title: 'HEAVY' }], internalNotes: 'STAFF', translations: { ar: { title: 'رحلة' }, fr: { title: 'FRENCH' } }, ...extra,
  });
  await Tour.collection.insertMany([
    tour(atOpen, 'nile', open), tour(atGone, 'reef', gone),
    tour(withdrawn, 'test-trip', open, { isPublished: false, archivedAt: new Date() }),
    tour(foreign, 'elsewhere', open, { tenantId: 'luxor-excursions' }),
  ] as never);
  await Blog.collection.insertMany([
    { _id: article, title: 'Weather', slug: 'weather', status: 'published' },
    { _id: draft, title: 'Old weather', slug: 'old-weather', status: 'archived' },
  ] as never);
}, 60_000);
afterAll(async () => { await mongoose.disconnect(); await server?.stop(); process.env = env; }, 60_000);

const request = (path: string) => new Request(`https://example.test${path}`);

it.each([
  ['public list', () => publicTours()],
  ['trip list', () => listTours()],
  ['catalogue feed', () => catalogue(request('/api/catalogue/export?limit=50'))],
])('%s: the trip stays, its withdrawn place and kind do not', async (_name, read) => {
  const body = await (await read()).text();
  expect(body).toContain('Trip reef');
  expect(body).toContain('Cairo');
  expect(body).not.toMatch(/Test: |test-pyramids|old-kind/);
});

it('the search box knows only what is on the site, with the price a guest sees', async () => {
  expect(await (await onSale()).json()).toEqual({ trips: { [String(atOpen)]: 50, [String(atGone)]: 50 }, articles: [String(article)] });
});

describe('one trip for the booking panel', () => {
  const read = async (id: unknown, query = '') => {
    const response = await panel(request(`/api/tours/${id}/panel${query}`), { params: Promise.resolve({ tourId: String(id) }) });
    return { status: response.status, body: await response.json(), kept: response.headers.get('cache-control') };
  };

  it('carries options, extras and days in the guest language, never kept, and nothing of staff or other languages', async () => {
    const { status, body, kept } = await read(atOpen, '?locale=ar');
    expect(status).toBe(200);
    expect(kept).toContain('no-store');
    expect(body).toMatchObject({
      _id: String(atOpen), title: 'رحلة', destination: { name: 'القاهرة' }, category: [{ slug: 'day-trips' }],
      bookingOptions: [{ price: 50, pricingKey: 'k1' }], addOns: [{ name: 'Lunch', price: 10 }], availability: { slots: [{ time: '08:00' }] },
    });
    expect(JSON.stringify(body)).not.toMatch(/HEAVY|STAFF|FRENCH|translations|old-kind/);
    expect((await read(atOpen, '?locale=xx')).body.title).toBe('Trip nile');
  });

  it('is not there for a withdrawn trip, another site, or no trip at all', async () => {
    expect((await read(withdrawn)).status).toBe(404);
    expect((await read(foreign)).status).toBe(404);
    expect((await read(new mongoose.Types.ObjectId())).status).toBe(404);
    expect((await read('nile')).status).toBe(400);
  });
});
