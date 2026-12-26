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
jest.mock('@/lib/auth/adminAuth', () => ({ requireAdminAuth: jest.fn(async () => ({ userId: '507f1f77bcf86cd799439098', name: 'Staff', email: 'staff@example.test', role: 'admin', permissions: ['manageTours'] })) }));
jest.mock('@/lib/admin/adminAudit', () => ({ withAdminAudit: (handler: unknown) => handler, registerAdminAuditDetail: jest.fn() }));
jest.mock('@/lib/storefront/revalidateTourStorefront', () => ({ revalidateStorefrontContent: jest.fn(), CATEGORY_PAGES_TAG: 'category-pages' }));

import dbConnect from '@/lib/dbConnect';
import { GET as listPages } from '@/app/api/attraction-pages/route';
import { GET as listAttractions } from '@/app/api/attractions/route';
import { GET as searchTours } from '@/app/api/search/tours/route';
import { GET as quote } from '@/app/api/tours/[tourId]/quote/route';
import { GET as stopSales } from '@/app/api/tours/[tourId]/stop-sales/route';
import { GET as availability } from '@/app/api/tours/[tourId]/availability/route';
import { GET as tourReviews } from '@/app/api/tours/[tourId]/reviews/route';
import { GET as reviews } from '@/app/api/reviews/route';
import { GET as listCategoryPages } from '@/app/api/categories/pages/route';
import { GET as internalLinks } from '@/app/api/navigation/internal-links/route';
import InternalLinkBlock from '@/lib/models/InternalLinkBlock';
import { GET as listCategories } from '@/app/api/categories/route';
import { PUT as saveOption } from '@/app/api/tours/[tourId]/booking-options/route';
import { DELETE as deleteReview, PUT as editReview } from '@/app/api/reviews/[id]/route';
import { GET as listBookings } from '@/app/api/bookings/route';
import { GET as dashboardBookings } from '@/app/api/user/bookings/route';
import { GET as booking } from '@/app/api/bookings/[id]/route';
import Tour from '@/lib/models/Tour';
import { listingFromPrice } from '@/lib/pricing/effectivePrice';
import { isRecordId } from '@/lib/utils/recordId';

const id = () => new mongoose.Types.ObjectId();
const category = { _id: id(), name: 'Temples', slug: 'temples', isPublished: true, longDescription: 'x'.repeat(5000), translations: { ar: { name: 'المعابد' } } };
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
}, 60_000);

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

describe('links block', () => {
  it('names places and categories in the page language where staff wrote only English', async () => {
    const link = (kind: string, recordId: unknown, label: Record<string, string>, href = '/x') => ({ id: `${kind}-${String(recordId)}`, label, href, enabled: true });
    await InternalLinkBlock.collection.insertOne({
      tenantId: 'default', enabled: true, heading: { en: 'Explore Egypt' },
      groups: [{ id: 'destinations', title: { en: 'Our own words' }, enabled: true, links: [link('category', category._id, { en: 'Temples' }), link('category', hidden._id, { en: 'Hidden' }), link('category', id(), { en: 'Written', ar: 'مكتوب' }),
        // Saved before the record was re-created: another id, the same address.
        link('category', id(), { en: 'Old id' }, '/temples')] }],
    });
    const block = async (locale: string) => (await (await internalLinks(get(`/api/navigation/internal-links?locale=${locale}`))).json()).data;
    expect(await block('ar')).toMatchObject({ heading: 'استكشف مصر', groups: [{ title: 'Our own words', links: [{ label: 'المعابد' }, { label: 'Hidden' }, { label: 'مكتوب' }, { label: 'المعابد' }] }] });
    expect(await block('en')).toMatchObject({ heading: 'Explore Egypt', groups: [{ links: [{ label: 'Temples' }, { label: 'Hidden' }, { label: 'Written' }, { label: 'Old id' }] }] });
  });
});

describe('category lists', () => {
  it('sends category pages as cards of this site', async () => {
    const body = await (await listCategoryPages(get('/api/categories/pages'))).json();
    expect(body).toMatchObject({ success: true, pagination: { total: 12 } });
    expect(body.data[0]).toMatchObject({ pageType: 'category', isPublished: true, categoryId: { name: 'Temples', slug: 'temples' } });
    for (const field of ['translations', 'longDescription', 'faqs', 'updatedBy']) expect(body.data[0]).not.toHaveProperty(field);
  });

  it('names categories in the asked language and leaves the page bodies out', async () => {
    const list = async (query: string) => (await (await listCategories(get(`/api/categories${query}`))).json()).data;
    expect((await list(''))).toEqual([expect.objectContaining({ name: 'Temples', slug: 'temples', tourCount: 6 })]);
    const [arabic] = await list('?locale=ar&includeEmpty=true');
    expect(arabic.name).toBe('المعابد');
    for (const field of ['translations', 'longDescription']) expect(arabic).not.toHaveProperty(field);
  });
});

describe('every tour can be reached and found in the visitor language', () => {
  beforeAll(async () => {
    await mongoose.connection.db!.collection('tours').insertMany(Array.from({ length: 119 }, (_, n) => ({
      title: `Desert ride ${n}`, slug: `desert-${n}`, isPublished: true, location: 'Hurghada', image: 'https://img.test/t.jpg', duration: '3 hours',
      description: 'Quad bikes', discountPrice: n === 0 ? 0 : 200 - n, rating: 4.5, category: [category._id],
      ...(n > 0 && { pricingSummary: { fromPrice: 200 - n, currency: 'USD', version: 1 } }),
      ...(n === 7 && { reviewCount: 3 }),
      translations: {
        ar: { title: n === 5 ? 'رحلة إلى أهرامات الجيزة' : `سفاري ${n}`, duration: '3 ساعات', description: n % 2 ? 'جولة في القاهرة' : 'جولة' },
        fr: { title: n === 5 ? 'Croisière sur le Nil' : `Balade ${n}` },
      },
    })));
  });
  afterAll(async () => { await mongoose.connection.db!.collection('tours').deleteMany({ slug: /^desert-/ }); });

  const search = async (query: string) => (await searchTours(get(`/api/search/tours${query}`))).json();
  const all = async (query: string) => {
    const slugs: string[] = [];
    let total = 0;
    for (let page = 1; ; page += 1) {
      const body = await search(`${query}&page=${page}&limit=24`);
      slugs.push(...body.tours.map((tour: { slug: string }) => tour.slug));
      total = body.pagination.total;
      if (!body.pagination.hasMore) return { slugs, total };
    }
  };

  it.each([['', 125], ['&q=desert', 119], ['&q=desert&sortBy=price-asc', 119], ['&sortBy=price-desc', 125], ['&sortBy=rating', 125]])(
    'pages %s through to the last tour, each once', async (query, expected) => {
      const { slugs, total } = await all(`?locale=en${query}`);
      expect(total).toBe(expected);
      expect(slugs).toHaveLength(expected);
      expect(new Set(slugs).size).toBe(expected);
    });

  it('sorts the whole list by the price shown, tours without a price last', async () => {
    const cheap = await all('?q=desert&sortBy=price-asc');
    expect(cheap.slugs[0]).toBe('desert-118');
    expect(cheap.slugs.at(-1)).toBe('desert-0');
    const dear = await all('?q=desert&sortBy=price-desc');
    expect(dear.slugs[0]).toBe('desert-1');
    expect(dear.slugs.at(-1)).toBe('desert-0');
  });

  it('keeps the plain list for a caller that asks for no page', async () => {
    const list = await search('');
    expect(Array.isArray(list)).toBe(true);
    expect(list).toHaveLength(100);
  });

  it('writes the card in the page language, and never sends the translations', async () => {
    const { tours } = await search('?q=desert&locale=ar&page=1');
    expect(tours[0].title).toMatch(/سفاري|رحلة/);
    expect(tours[0].duration).toBe('3 ساعات');
    expect(tours[0]).not.toHaveProperty('translations');
    expect(tours[0]).not.toHaveProperty('_score');
    expect((await search('?q=desert&locale=xx&page=1')).tours[0].title).toMatch(/^Desert/);
  });

  it.each([['ar', 'الاهرامات', 'رحلة إلى أهرامات الجيزة'], ['ar', 'القاهرة', null], ['fr', 'croisiere', 'Croisière sur le Nil'], ['fr', 'Croisière', 'Croisière sur le Nil']])(
    'finds %s words as they are typed: %s', async (locale, word, first) => {
      const body = await search(`?q=${encodeURIComponent(word)}&locale=${locale}&page=1`);
      expect(body.pagination.total).toBe(first ? 1 : 59);
      if (first) expect(body.tours[0].title).toBe(first);
    });

  it.each(['?q=(', '?q=a', '?q=%5C', '?q=.*%2B%3F', '?minPrice=abc&maxPrice=5x', '?categories=bad,zzzzzzzzzzzz', '?page=x&limit=-2', `?q=${'desert '.repeat(400)}`])(
    'answers %s without failing', async (query) => {
      expect((await searchTours(get(`/api/search/tours${query}`))).status).toBe(200);
    });

  it('filters by score only where real reviews back it', async () => {
    const { tours, pagination } = await search('?ratings=4&page=1');
    expect(pagination.total).toBe(1);
    expect(tours[0].slug).toBe('desert-7');
  });
});

describe('a customer sees their own bookings', () => {
  const mine = '507f1f77bcf86cd799439099';
  const make = (n: number, extra: Record<string, unknown> = {}) => ({
    _id: id(), user: new mongoose.Types.ObjectId(mine), bookedAs: 'signed_in', bookingReference: `QA-${n}`, date: new Date('2027-01-12'), dateString: '2027-01-12', time: '08:00', guests: 2, totalPrice: 90,
    status: 'Confirmed', createdAt: new Date(Date.UTC(2026, 0, 1, 0, n)), ...extra,
  });
  const gone = make(50, { tour: id() });
  beforeAll(async () => {
    const orange = await Tour.findOne({ slug: 'orange-0' }).lean();
    await Tour.collection.updateOne({ _id: orange!._id }, { $set: { translations: { ar: { title: 'جزيرة البرتقال', duration: '8 ساعات' } } } });
    await mongoose.connection.db!.collection('users').insertOne({ _id: new mongoose.Types.ObjectId(mine), firstName: 'Qa', lastName: 'Guest', email: 'qa@example.test' });
    await mongoose.connection.db!.collection('bookings').insertMany([
      ...Array.from({ length: 23 }, (_, n) => make(n, { tour: orange!._id })), gone,
      make(99, { user: id(), tour: orange!._id }), make(98, { tenantId: 'another-site', tour: orange!._id }),
    ]);
  });
  const list = async (query: string) => (await listBookings(get(`/api/bookings${query}`))).json();

  it('reaches the last one, keeps one whose tour is gone, and shows nobody else', async () => {
    const first = await list('?limit=20&page=1&locale=ar');
    const second = await list('?limit=20&page=2&locale=ar');
    expect(first.pagination).toMatchObject({ totalCount: 24, hasNextPage: true });
    const references = [...first.data, ...second.data].map((item: { bookingReference: string }) => item.bookingReference);
    expect(new Set(references).size).toBe(24);
    expect(references).not.toEqual(expect.arrayContaining(['QA-99']));
    expect(references).not.toEqual(expect.arrayContaining(['QA-98']));
    expect(first.data[0]).toMatchObject({ bookingReference: 'QA-50', tour: null });
    expect(first.data[1].tour).toMatchObject({ title: 'جزيرة البرتقال', duration: '8 ساعات' });
    expect(first.data[1].tour).not.toHaveProperty('translations');
  });

  it('opens a booking whose tour is gone, and the dashboard counts it', async () => {
    const answer = await booking(get(`/api/bookings/${String(gone._id)}?locale=ar`), { params: Promise.resolve({ id: String(gone._id) }) });
    expect(answer.status).toBe(200);
    expect((await answer.json()).data).toMatchObject({ bookingReference: 'QA-50', tour: null });
    const dashboard = await (await dashboardBookings(get('/api/user/bookings?locale=en'))).json();
    expect(dashboard.data).toHaveLength(24);
    expect(dashboard.data[1].tour.title).toBe('Orange Island 0');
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
    ['option save', async (v) => saveOption(new NextRequest(`https://example.test/api/tours/${v}/booking-options`, { method: 'PUT', body: JSON.stringify({ index: 0, option: { type: 'Per Person', label: 'Shared', price: 40 } }) }), tour(v))],
    ['review edit', async (v) => editReview(new NextRequest(`https://example.test/api/reviews/${v}`, { method: 'PUT', body: JSON.stringify({ rating: 5, comment: 'Lovely day' }) }), record(v))],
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
