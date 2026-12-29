/** @jest-environment node */
import React from 'react';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

// 28 Dec 2026: an attraction or catalogue page sent every trip on it as a whole record in five
// languages (2.7 MB for one page), and read everything twice, for its head and for its body.
jest.mock('@/components/Header', () => () => null);
jest.mock('@/components/Footer', () => () => null);
jest.mock('@/components/AttractionLandingPage', () => function Attraction() { return null; });
jest.mock('@/components/AttractionPageTemplate', () => function Catalogue() { return null; });
// Outside a real request React keeps nothing; here it keeps for one test, as it does for one visit.
jest.mock('react', () => ({
  ...jest.requireActual('react'),
  cache: (read: (...args: unknown[]) => unknown) => {
    const kept = new Map<string, unknown>();
    ((globalThis as unknown as { kept?: Map<string, unknown>[] }).kept ??= []).push(kept);
    return (...args: unknown[]) => {
      const key = JSON.stringify(args);
      if (!kept.has(key)) kept.set(key, read(...args));
      return kept.get(key);
    };
  },
}));

import Tour from '@/lib/models/Tour';
import Destination from '@/lib/models/Destination';
import Category from '@/lib/models/Category';
import AttractionPage from '@/lib/models/AttractionPage';
import { getAttractionMetadata, renderAttractionDetail } from '@/app/[locale]/attraction/[slug]/AttractionDetailContent';
import { getCataloguePageMetadata, renderCataloguePage } from '@/app/[locale]/category/[category-name]/CataloguePageContent';

const nextVisit = () => (globalThis as unknown as { kept: Map<string, unknown>[] }).kept.forEach((kept) => kept.clear());

let server: MongoMemoryServer;
const [city, sea, attraction, catalogue] = Array.from({ length: 4 }, () => new mongoose.Types.ObjectId());
const env = { ...process.env };
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri('attraction');
  await mongoose.connect(process.env.MONGODB_URI);
}, 60_000);
afterAll(async () => { await mongoose.disconnect(); await server?.stop(); process.env = env; }, 60_000);
beforeEach(async () => {
  nextVisit();
  for (const model of [Tour, Destination, Category, AttractionPage]) await model.collection.deleteMany({});
  await Destination.collection.insertOne({ _id: city, name: 'Cairo', slug: 'cairo', country: 'Egypt', isPublished: true, translations: { ar: { name: 'القاهرة' }, fr: { name: 'FRENCH' } } } as never);
  await Category.collection.insertOne({ _id: sea, name: 'Sea', slug: 'sea', isPublished: true, translations: { ar: { name: 'بحر' }, fr: { name: 'FRENCH' } } } as never);
  const page = { heroImage: '/h.jpg', gridTitle: 'Trips', urlType: 'direct', isPublished: true, longDescription: 'Long', translations: { ar: { title: 'الأهرامات' }, fr: { title: 'FRENCH' } } };
  await AttractionPage.collection.insertMany([
    { ...page, _id: attraction, slug: 'pyramids', title: 'Pyramids', pageType: 'attraction' },
    { ...page, _id: catalogue, slug: 'sea-trips', title: 'Sea trips', pageType: 'category', categoryId: sea },
  ] as never);
  await Tour.collection.insertMany([5, 4].map((rating) => ({
    slug: `trip-${rating}`, title: `Trip ${rating}`, description: 'A day', duration: '3 hours', difficulty: 'Easy', image: '/t.jpg', rating, reviewCount: 2,
    isPublished: true, discountPrice: 50, destination: city, category: [sea], attractions: [attraction], createdAt: new Date('2026-05-01'),
    highlights: ['View'], tags: ['Nile'], bookingOptions: [{ type: 'Per Person', label: 'Shared', price: 50 }],
    itinerary: [{ title: 'HEAVY' }], faq: [{ question: 'HEAVY' }], imageMetadata: [{ url: 'HEAVY' }],
    translations: { ar: { title: `رحلة ${rating}`, duration: 'ثلاث ساعات', difficulty: 'سهل' }, fr: { title: 'FRENCH' } },
  })) as never);
});
afterEach(() => jest.restoreAllMocks());

const kinds = [
  ['attraction', 'pyramids', renderAttractionDetail, getAttractionMetadata, 'attraction'],
  ['catalogue', 'sea-trips', renderCataloguePage, getCataloguePageMetadata, 'page'],
] as const;
const sent = async (render: (slug: string, locale: string) => Promise<React.ReactElement | null>, slug: string, locale: string, prop: string) => {
  const tree = await render(slug, locale) as unknown as { props: { children: { props: Record<string, never> }[] } } | null;
  return tree?.props.children.find((child) => child?.props?.[prop])?.props[prop] as unknown as { title: string; tours: Record<string, unknown>[]; totalTours: number };
};

describe.each(kinds)('%s page', (_kind, slug, render, metadata, prop) => {
  it('sends what the cards draw, in the page language, and nothing of the other languages', async () => {
    const page = await sent(render, slug, 'ar', prop);
    expect(page).toMatchObject({ title: 'الأهرامات', totalTours: 2 });
    expect(page.tours.map((tour) => tour.title)).toEqual(['رحلة 5', 'رحلة 4']);
    expect(page.tours[0]).toMatchObject({
      slug: 'trip-5', duration: 'ثلاث ساعات', difficulty: 'سهل', image: '/t.jpg', rating: 5, reviewCount: 2, discountPrice: 50, highlights: ['View'], tags: ['Nile'],
      createdAt: '2026-05-01T00:00:00.000Z', destination: { name: 'القاهرة', slug: 'cairo' }, category: [{ name: 'بحر', slug: 'sea' }], bookingOptions: [{ price: 50 }],
    });
    expect(JSON.stringify(page)).not.toMatch(/FRENCH|HEAVY|translations/);
  });

  it('reads the page once for its head and its body, and again for the next visit', async () => {
    const reads = jest.spyOn(AttractionPage, 'findOne');
    const trips = jest.spyOn(Tour, 'find');
    expect(await metadata(slug, 'en')).toMatchObject({ alternates: expect.anything() });
    expect(trips).not.toHaveBeenCalled();
    await render(slug, 'en');
    expect(reads).toHaveBeenCalledTimes(1);

    await Tour.collection.updateMany({}, { $set: { discountPrice: 77 } });
    nextVisit();
    expect((await sent(render, slug, 'en', prop)).tours[0].discountPrice).toBe(77);
  });

  it('is not found for a wrong address, but an error when the read fails', async () => {
    expect(await render('nothing', 'en')).toBeNull();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(Tour, 'find').mockImplementation((() => { throw new Error('away'); }) as never);
    await expect(render(slug, 'en')).rejects.toThrow('away');
  });

  it('a withdrawn place or kind is not named on a card (29 Dec: the names are joined here, not by populate)', async () => {
    await Destination.collection.updateMany({}, { $set: { isPublished: false } });
    await Category.collection.updateMany({}, { $set: { archivedAt: new Date() } });
    nextVisit();
    const page = await sent(render, slug, 'en', prop);
    expect(page.tours).toHaveLength(2);
    for (const tour of page.tours) expect(tour).toMatchObject({ destination: null, category: [] });
  });
});

describe('an attraction page without trips of its own', () => {
  const show = async () => { nextVisit(); return (await sent(renderAttractionDetail, 'pyramids', 'en', 'attraction')); };
  beforeEach(async () => { await Tour.collection.updateMany({}, { $set: { attractions: [] } }); });

  it('shows trips that name it, else the featured ones, else none', async () => {
    expect(await show()).toMatchObject({ tours: [], totalTours: 0 });
    await Tour.collection.updateOne({ slug: 'trip-4' }, { $set: { isFeatured: true } });
    expect((await show()).tours.map((tour) => tour.slug)).toEqual(['trip-4']);
    await Tour.collection.updateOne({ slug: 'trip-5' }, { $set: { title: 'Pyramids at dawn' } });
    expect(await show()).toMatchObject({ totalTours: 1, tours: [{ slug: 'trip-5' }] });
  });

  it('asks for all three at once instead of waiting three times', async () => {
    let asked = 0;
    const answers: Array<() => void> = [];
    const real = Tour.find.bind(Tour);
    jest.spyOn(Tour, 'find').mockImplementation(((...args: Parameters<typeof Tour.find>) => {
      asked += 1;
      const query = real(...args) as unknown as { lean: () => Promise<unknown> };
      const lean = query.lean.bind(query);
      query.lean = (() => new Promise((resolve, reject) => { answers.push(() => { lean().then(resolve, reject); }); })) as never;
      return query;
    }) as never);
    const page = show();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(asked).toBe(3);
    answers.forEach((answer) => answer());
    expect((await page).tours).toEqual([]);
  });
});
