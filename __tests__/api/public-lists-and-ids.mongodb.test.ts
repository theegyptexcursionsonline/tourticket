/** @jest-environment node */
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { MongoMemoryServer } from 'mongodb-memory-server';

// Public reads on a real database engine: what the lists send, that every page
// of them can be reached, and that a malformed id is a bad request (400).
jest.mock('@/lib/algolia', () => ({ syncTourToAlgolia: jest.fn(async () => undefined), deleteTourFromAlgolia: jest.fn(async () => undefined) }));
jest.mock('@/lib/auth/customerSession', () => ({
  authenticateCustomerSession: jest.fn(async () => ({ success: true, user: { _id: '507f1f77bcf86cd799439099' } })),
}));

import dbConnect from '@/lib/dbConnect';
import { GET as listPages } from '@/app/api/attraction-pages/route';
import { GET as listAttractions } from '@/app/api/attractions/route';
import { GET as searchTours } from '@/app/api/search/tours/route';
import { GET as quote } from '@/app/api/tours/[tourId]/quote/route';
import { GET as stopSales } from '@/app/api/tours/[tourId]/stop-sales/route';
import { GET as availability } from '@/app/api/tours/[tourId]/availability/route';
import { GET as tourReviews } from '@/app/api/tours/[tourId]/reviews/route';
import { GET as reviews } from '@/app/api/reviews/route';
import { DELETE as deleteReview } from '@/app/api/reviews/[id]/route';
import { GET as booking } from '@/app/api/bookings/[id]/route';
import Tour from '@/lib/models/Tour';
import { listingFromPrice } from '@/lib/pricing/effectivePrice';
import { isRecordId } from '@/lib/utils/recordId';

const id = () => new mongoose.Types.ObjectId();
const category = { _id: id(), name: 'Temples', slug: 'temples', isPublished: true };
const hidden = { _id: id(), name: 'Hidden', slug: 'hidden', isPublished: false };
const long = 'x'.repeat(5000);
const env = { ...process.env };
let server: MongoMemoryServer;

const pageDoc = (n: number, extra: Record<string, unknown> = {}) => ({
  _id: id(), title: `Page ${n}`, slug: `page-${n}`, gridTitle: `Grid ${n}`, heroImage: 'https://img.test/h.jpg',
  images: ['https://img.test/1.jpg', 'https://img.test/2.jpg'], pageType: n % 2 ? 'attraction' : 'category', isPublished: true,
  // The same creation moment for all, so only the tie-break keeps the paging stable.
  createdAt: new Date('2026-01-01'), categoryId: category._id, longDescription: long, faqs: [{ question: 'q', answer: 'a' }],
  translations: { ar: { title: long } }, updatedBy: 'staff@example.test', ...extra,
});

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri('eeo-public-lists');
  await dbConnect();
  await Tour.init();
  const db = mongoose.connection.db!;
  await db.collection('categories').insertMany([category, hidden]);
  await db.collection('attractionpages').insertMany([
    ...Array.from({ length: 23 }, (_, n) => pageDoc(n)),
    pageDoc(100, { isPublished: false }), pageDoc(101, { archivedAt: new Date() }), pageDoc(102, { tenantId: 'another-site' }),
    pageDoc(103, { categoryId: hidden._id, pageType: 'attraction', featured: true }),
  ]);
  await db.collection('tours').insertMany(Array.from({ length: 6 }, (_, n) => ({
    title: `Orange Island ${n}`, slug: `orange-${n}`, isPublished: true, location: 'Hurghada', image: 'https://img.test/t.jpg', duration: '8 hours',
    description: 'A snorkelling cruise', longDescription: long, translations: { ar: { title: long } }, rating: 5, discountPrice: 50, updatedBy: 'staff@example.test',
    category: [category._id], bookingOptions: [{ type: 'Per Person', price: 43.7, label: 'Shared', description: long, timeSlots: [{ time: '08:00', price: 41, capacity: 9 }] }],
  })));
}, 120_000);

afterAll(async () => {
  await mongoose.disconnect();
  await server?.stop();
  process.env = env;
});

const get = (url: string) => new NextRequest(`https://example.test${url}`);
const pagesAt = async (query = '') => (await listPages(get(`/api/attraction-pages${query}`))).json();

describe('list of attraction pages', () => {
  it('sends every published page of this site as a card, without bodies, translations or staff fields', async () => {
    const body = await pagesAt();
    expect(body).toMatchObject({ success: true, pagination: { page: 1, limit: 500, total: 24, totalPages: 1, hasMore: false } });
    expect(body.data).toHaveLength(24);
    expect(body.data[0]).toMatchObject({ slug: 'page-103', categoryId: null });
    const card = body.data[1];
    expect(card).toMatchObject({ gridTitle: expect.any(String), heroImage: 'https://img.test/h.jpg', images: ['https://img.test/1.jpg'], categoryId: { name: 'Temples', slug: 'temples' } });
    for (const field of ['translations', 'longDescription', 'faqs', 'updatedBy']) expect(card).not.toHaveProperty(field);
    expect(JSON.stringify(body).length).toBeLessThan(24 * 700);
  });

  it('reaches the last page with nothing repeated or skipped', async () => {
    const seen: string[] = [];
    for (let page = 1; ; page += 1) {
      const body = await pagesAt(`?limit=5&page=${page}`);
      seen.push(...body.data.map((item: { slug: string }) => item.slug));
      if (!body.pagination.hasMore) { expect(page).toBe(5); break; }
    }
    expect(seen).toHaveLength(24);
    expect(new Set(seen).size).toBe(24);
    expect((await pagesAt('?limit=5&page=9')).data).toEqual([]);
  });

  it('answers a nonsense limit or page as if it was not sent', async () => {
    for (const query of ['?limit=abc', '?limit=-3', '?limit=99999999', '?page=x', '?limit=']) expect((await pagesAt(query)).data).toHaveLength(24);
    expect((await pagesAt('?limit=0')).data).toHaveLength(1);
    expect((await pagesAt('?limit=9999')).pagination.limit).toBe(500);
  });

  it('keeps the attraction list to attractions, of this site only', async () => {
    const body = await (await listAttractions(get('/api/attractions'))).json();
    expect(body.data).toHaveLength(12);
    expect(new Set(body.data.map((item: { pageType: string }) => item.pageType))).toEqual(new Set(['attraction']));
  });
});

describe('tour search', () => {
  it.each(['?q=orange', '?q=oran', '?q=orenge', ''])('%s sends card fields and the same price as the whole record', async (query) => {
    const tours = await (await searchTours(get(`/api/search/tours${query}`))).json();
    expect(tours).toHaveLength(6);
    for (const field of ['translations', 'longDescription', 'description', 'updatedBy']) expect(tours[0]).not.toHaveProperty(field);
    expect(tours[0].category[0].name).toBe('Temples');
    const whole = await Tour.findById(tours[0]._id).lean();
    expect(listingFromPrice(tours[0])).toBe(listingFromPrice(JSON.parse(JSON.stringify(whole))));
    expect(listingFromPrice(tours[0])).toBe(41);
    expect(JSON.stringify(tours).length).toBeLessThan(6 * 900);
  });

  it('lists equal matches in the same order every time', async () => {
    const order = async () => (await (await searchTours(get('/api/search/tours?q=orange'))).json()).map((tour: { slug: string }) => tour.slug).join();
    expect(new Set([await order(), await order(), await order()]).size).toBe(1);
  });
});

describe('malformed ids', () => {
  // The driver itself accepts any 12 characters as an id.
  const bad = ['not-an-id', '123', 'zzzzzzzzzzzz', '507f1f77bcf86cd79943901', '507f1f77bcf86cd79943901z'];
  const tour = (tourId: string) => ({ params: Promise.resolve({ tourId }) });
  const record = (value: string) => ({ params: Promise.resolve({ id: value }) });
  const calls: Array<[string, (value: string) => Promise<Response>]> = [
    ['price', (v) => quote(get(`/api/tours/${v}/quote?date=2027-01-12&time=08:00`), tour(v))],
    ['stop sales', (v) => stopSales(get(`/api/tours/${v}/stop-sales?month=1&year=2027`), tour(v))],
    ['availability', (v) => availability(get(`/api/tours/${v}/availability?month=2027-01`), tour(v))],
    ['tour reviews', (v) => tourReviews(get(`/api/tours/${v}/reviews`), tour(v))],
    ['reviews', (v) => reviews(get(`/api/reviews?tourId=${v}`))],
    ['review removal', (v) => deleteReview(get(`/api/reviews/${v}`), record(v))],
    ['booking', (v) => booking(get(`/api/bookings/${v}`), record(v))],
  ];

  it.each(calls)('%s answers 400, and an unknown but valid id is not a server failure', async (_name, call) => {
    for (const value of bad) expect({ value, status: (await call(value)).status }).toEqual({ value, status: 400 });
    expect((await call(String(id()))).status).toBeLessThan(500);
  });

  it('recognises a record id', () => {
    expect(isRecordId('507f1f77bcf86cd799439011')).toBe(true);
    expect(isRecordId('507F1F77BCF86CD799439011')).toBe(true);
    for (const value of [...bad, '', null, undefined, 5, { $ne: null }]) expect(isRecordId(value)).toBe(false);
  });
});
