/** @jest-environment node */
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { renderToStaticMarkup } from 'react-dom/server';

// A guest must hear, read and find the same "from" price. The published feed
// (the voice assistant reads it), the header search and the tour lists sent the
// stored base price, a figure no option sells at on 70 of 217 live tours
// (26 Dec 2026: a $1,800 cruise was told as $1,400). Real records, real queries.
jest.mock('@/lib/algolia', () => new Proxy({}, { get: () => jest.fn(async () => undefined) }));
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

jest.mock('@/lib/revenue/machineResponse', () => ({ authenticateRevenueRequest: jest.fn(async () => ({})) }));

import dbConnect from '@/lib/dbConnect';
import Tour from '@/lib/models/Tour';
import TourPriceDisplay from '@/components/pricing/TourPriceDisplay';
import { listingFromPrice, type CustomerPricedTour } from '@/lib/pricing/effectivePrice';
import { toToursIndexPayload } from '@/lib/content/storefrontTourPayload';
import { tourDisplayPrice } from '@/lib/blog/blogDisplay';
import { blogRelatedPopulations } from '@/lib/content/blogReferences';
import { loadWelcomeTourRecommendations } from '@/lib/auth/welcomeRecommendations';
import { GET as feed } from '@/app/api/catalogue/export/route';
import { GET as headerSearch } from '@/app/api/search/live/route';
import { GET as search } from '@/app/api/search/tours/route';
import { GET as list } from '@/app/api/tours/list/route';
import { GET as signedCatalogue } from '@/app/api/v1/revenue/catalog/route';
import { GET as tourOptions } from '@/app/api/tours/[tourId]/options/route';
import { resolveEffectivePrice } from '@/lib/revenue/pricingResolver';
import { GET as publicList } from '@/app/api/tours/public/route';

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000);
const option = (price: number, extra: object = {}) => ({ type: 'Per Person', label: 'Shared', price, timeSlots: [], ...extra });

/** [name, stored fields, price a guest must see, unit] */
const CASES: Array<[string, object, number | null, string]> = [
  ['ordinary', { discountPrice: 45, bookingOptions: [option(45), option(60)], pricingSummary: { fromPrice: 45, version: 0 } }, 45, 'person'],
  ['unsold base price', { discountPrice: 1400, bookingOptions: [option(1800), option(2100)], pricingSummary: { fromPrice: 1800, version: 0 } }, 1800, 'person'],
  ['whole-group options only', { discountPrice: 139, bookingOptions: [option(66.28, { type: 'Per Group' }), option(183.55, { type: 'Per Group' })], pricingSummary: { fromPrice: 66.28, version: 0 } }, 66.28, 'group'],
  ['family option cheaper than the per-person one', { discountPrice: 20, bookingOptions: [option(50, { type: 'Per Family' }), option(80)], pricingSummary: { fromPrice: 50, version: 0 } }, 80, 'person'],
  ['dated lower price on coming days', { discountPrice: 100, bookingOptions: [option(100)], pricingSummary: { fromPrice: 85, version: 3, validThrough: day(10) } }, 85, 'person'],
  ['expired dated price', { discountPrice: 90, bookingOptions: [option(100)], pricingSummary: { fromPrice: 85, version: 3, validThrough: day(-3) } }, 100, 'person'],
  ['starting times carry the price', { discountPrice: 12, bookingOptions: [option(0, { timeSlots: [{ time: '08:00', price: 34.5 }, { time: '14:00', price: 40 }] })], pricingSummary: { fromPrice: 34.5, version: 0 } }, 34.5, 'person'],
  ['nothing priced', { discountPrice: 0, bookingOptions: [option(0)], pricingSummary: { version: 0 } }, null, 'person'],
];
const slugOf = (index: number) => `zebra-trip-${index}`;

const env = { ...process.env };
let server: MongoMemoryServer;

// A real database on a busy machine needs more than the five seconds of a unit test.
jest.setTimeout(60_000);

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri('eeo-one-price');
  await dbConnect();
  await Tour.init();
  await mongoose.connection.db!.collection('tours').insertMany(CASES.map(([name, fields], index) => ({
    title: `Zebra trip ${name}`,
    slug: slugOf(index),
    tenantId: 'default',
    isPublished: true,
    description: 'A day out',
    duration: '8 hours',
    image: 'https://img.test/a.jpg',
    images: ['https://img.test/a.jpg'],
    tags: ['zebra'],
    category: [],
    updatedAt: day(-index),
    createdAt: day(-index),
    ...fields,
  })));
}, 120_000);

afterAll(async () => {
  await mongoose.disconnect();
  await server?.stop();
  process.env = env;
}, 60_000);

const request = (path: string) => new NextRequest(`http://localhost${path}`);
const body = async (response: Response) => {
  expect(response.status).toBe(200);
  return response.json();
};
type Row = CustomerPricedTour & { slug: string; title: string; priceUnit?: string | null };
const bySlug = <T extends { slug: string }>(rows: T[]) => new Map(rows.map((row) => [row.slug, row]));
const feedDocs = async () => bySlug<{ slug: string; text: string; contentHash: string }>(
  (await body(await feed(request('/api/catalogue/export?limit=100')))).documents,
);

describe.each(CASES.map(([name, , price, unit], index) => [name, index, price, unit] as const))('%s', (name, index, price, unit) => {
  const slug = slugOf(index);

  it('the trip page shows it', async () => {
    const stored = await Tour.findOne({ slug }).lean();
    const html = renderToStaticMarkup(<TourPriceDisplay tour={stored as never} formatPrice={(value) => `$${value.toFixed(2)}`} />);
    if (price === null) {
      expect(html).toContain('price.onRequest');
    } else {
      expect(html).toContain(`$${price.toFixed(2)}`);
      expect(html).toContain(unit === 'person' ? 'tourPage.perPerson' : 'price.perGroup');
    }
  });

  it('the published feed says the same, and nothing when there is no price', async () => {
    const { text } = (await feedDocs()).get(slug)!;
    const line = /^Price from: .*$/m.exec(text)?.[0];
    expect(line).toBe(price === null ? undefined : `Price from: ${price} USD per ${unit}`);
  });

  it('the header search shows it', async () => {
    const byWord = (await body(await headerSearch(request(`/api/search/live?q=${encodeURIComponent(name)}`)))).data as Row[];
    const noWord = (await body(await headerSearch(request('/api/search/live')))).data as Row[];
    for (const rows of [byWord, noWord]) {
      const row = bySlug(rows).get(slug)!;
      expect([row.price, row.discountPrice]).toEqual([price, price]);
      expect(row).not.toHaveProperty('bookingOptions');
      expect(row).not.toHaveProperty('pricingSummary');
    }
  });

  it('search results and the tour list show it', async () => {
    const { tours: rows } = await body(await search(request('/api/search/tours?q=zebra&page=1'))) as { tours: Row[] };
    expect(listingFromPrice(bySlug(rows).get(slug))).toBe(price);
    const stored = JSON.parse(JSON.stringify(await Tour.findOne({ slug }).lean()));
    expect(listingFromPrice(toToursIndexPayload({ ...stored, categories: [] }) as CustomerPricedTour)).toBe(price);
  });

  it('the public tour lists send it', async () => {
    const listed = bySlug<Row>((await body(await list())).tours).get(slug)!;
    expect([listed.price, listed.discountPrice, listed.priceUnit]).toEqual([price, price, price === null ? null : unit]);
    const open = (await body(await publicList())).data as Row[];
    expect(open.find((row) => row.title === `Zebra trip ${name}`)!.price).toBe(price);
  });

  it('blog cards show it', async () => {
    const card = blogRelatedPopulations('detail').find(({ path }) => path === 'relatedTours')!;
    const preview = await Tour.findOne({ slug }).select(card.select as string).lean();
    expect(tourDisplayPrice(preview as never)).toBe(price);
  });
});

it('mails name the same price and its unit', async () => {
  const recommended = await loadWelcomeTourRecommendations(3);
  expect(recommended.map((tour) => (tour as { fromPrice?: string | null }).fromPrice)).toEqual(['From $45', 'From $1800', 'From $66.28 per group']);
});

it('the signed catalogue quotes the standard price the price-write guard works out', async () => {
  const _id = new mongoose.Types.ObjectId();
  await Tour.collection.insertOne({ _id, title: 'Percentage off', slug: 'percentage-off', tenantId: 'default', isPublished: true, discountPrice: 100, discountPercent: 10, bookingOptions: [] } as never);
  const { tours } = await body(await signedCatalogue(request('/api/v1/revenue/catalog'))) as { tours: Array<{ id: string; sourceVersion: string; options: Array<{ key: string; guestPrices: { adult: number } }> }> };
  const row = tours.find((tour) => tour.id === String(_id))!;
  const guard = await resolveEffectivePrice({ tourId: String(_id), date: day(20).toISOString().slice(0, 10), time: '09:00' });
  expect(row.options[0].guestPrices.adult).toBe(90);
  expect(row.options[0].guestPrices.adult).toBe(guard.cataloguePrices.adult);
  expect(row.sourceVersion).toBe(guard.sourceVersion);
  await Tour.collection.deleteOne({ _id });
});

it('option names follow the language; keys, prices, times and limits do not move', async () => {
  const _id = new mongoose.Types.ObjectId();
  await Tour.collection.insertOne({ _id, title: 'Reef', slug: 'reef-options', tenantId: 'default', isPublished: true, discountPrice: 1,
    bookingOptions: [{ pricingKey: 'k1', type: 'Per Group', label: 'Whole boat', price: 90, maxCapacity: 8, timeSlots: [{ time: '08:00', capacity: 4 }] }, { pricingKey: 'k2', type: 'Per Person', label: 'Shared', price: 30, timeSlots: [{ time: '09:00', price: 25 }] }],
    translations: { ar: { bookingOptions: [{ label: 'القارب بالكامل' }, { label: 'رحلة مشتركة' }] } } } as never);
  type Option = { title: string; description: string; highlights: string[]; difficulty: string; groupSize: string };
  const ask = async (query: string) => body(await tourOptions(request(`/api/tours/${_id}/options${query}`), { params: Promise.resolve({ tourId: String(_id) }) })) as Promise<Option[]>;
  const [plain, arabic, unknown] = [await ask(''), await ask('?locale=ar'), await ask('?locale=xx')];
  expect(plain.map(({ title }) => title)).toEqual(['Whole boat', 'Shared']);
  expect(arabic.map(({ title }) => title)).toEqual(['القارب بالكامل', 'رحلة مشتركة']);
  expect(unknown).toEqual(plain);
  const facts = (rows: Option[]) => rows.map(({ title: _title, ...rest }) => rest);
  expect(facts(arabic)).toEqual(facts(plain));
  // Nothing authored, nothing invented.
  expect(plain[1]).toMatchObject({ description: '', highlights: [], difficulty: '', groupSize: '' });
  await Tour.collection.deleteOne({ _id });
});

it('the feed marks a tour as changed when its price changes, and only then', async () => {
  const hash = async () => (await feedDocs()).get(slugOf(0))!.contentHash;
  const before = await hash();
  expect(await hash()).toBe(before);
  await Tour.collection.updateOne({ slug: slugOf(0) }, { $set: { 'bookingOptions.0.price': 47 } });
  expect(await hash()).not.toBe(before);
  await Tour.collection.updateOne({ slug: slugOf(0) }, { $set: { 'bookingOptions.0.price': 45 } });
  expect(await hash()).toBe(before);
});
