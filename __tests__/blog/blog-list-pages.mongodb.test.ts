/** @jest-environment node */
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { MongoMemoryServer } from 'mongodb-memory-server';

// The list used to read every published post, whole, on each render. Real database engine.
let server: MongoMemoryServer;
import Blog from '@/lib/models/Blog';
import { readBlogPage, readFeaturedPosts } from '@/lib/blog/blogList';
import { BLOG_PAGE_SIZE } from '@/lib/blog/blogDisplay';
import { GET } from '@/app/api/blog/list/route';

const env = { ...process.env };
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri('blog');
  const same = new Date('2026-11-01T08:00:00Z');
  const post = (i: number, extra = {}) => ({
    title: `Article ${i}`, slug: `article-${i}`, excerpt: 'About Egypt', content: 'BODY '.repeat(50), status: 'published',
    category: i % 2 ? 'adventure' : 'travel-tips', tags: ['nile'], featured: i < 5, author: 'Team', publishedAt: same,
    featuredImage: 'https://example.test/a.jpg', translations: { ar: { title: `مقال ${i} عن الأهرامات`, excerpt: 'مصر', content: 'BODY' }, fr: { title: 'FRENCH' } }, ...extra,
  });
  await mongoose.connect(process.env.MONGODB_URI);
  await Blog.collection.insertMany([
    ...Array.from({ length: 30 }, (_, i) => post(i)),
    post(90, { status: 'draft' }), post(91, { tenantId: 'luxor-excursions' }),
  ] as never);
}, 60_000);
afterAll(async () => { await mongoose.disconnect(); await server?.stop(); process.env = env; }, 60_000);
afterEach(() => jest.restoreAllMocks());

const ask = async (query: string) => { const response = await GET(new NextRequest(`http://localhost/api/blog/list?${query}`)); return { status: response.status, body: await response.json() }; };

it('reaches every published post of this site once, page by page', async () => {
  const seen: string[] = [];
  for (let page = 1; page <= 3; page += 1) {
    const { posts, total } = await readBlogPage({ locale: 'en', page });
    expect(total).toBe(30);
    expect(posts.length).toBeLessThanOrEqual(BLOG_PAGE_SIZE);
    seen.push(...posts.map((post) => post.slug));
  }
  expect(new Set(seen).size).toBe(30);
  expect(seen).toHaveLength(30);
  expect((await readBlogPage({ locale: 'en', page: 4 })).posts).toEqual([]);
  expect(await readFeaturedPosts('en')).toHaveLength(3);
});

it('sends cards in the asked language and nothing of the article itself', async () => {
  const { status, body } = await ask('locale=ar&page=2');
  expect(status).toBe(200);
  expect(body.posts[0].title).toMatch(/^مقال/);
  expect(JSON.stringify(body)).not.toMatch(/BODY|FRENCH|translations|content/);
});

it('searches and filters the whole list, not the page shown', async () => {
  expect((await ask('locale=en&category=adventure')).body.total).toBe(15);
  expect((await ask('locale=en&q=article%2029')).body.posts.map((post: { slug: string }) => post.slug)).toEqual(['article-29']);
  // Without its hamza, as it is often typed.
  expect((await ask(`locale=ar&q=${encodeURIComponent('الاهرامات')}`)).body.total).toBe(30);
  expect((await ask('locale=en&q=.*')).body.total).toBe(0);
});

it('refuses nonsense and says so when the list cannot be read', async () => {
  expect((await ask('category[$ne]=x&page=-1&locale=xx')).body.posts).toHaveLength(BLOG_PAGE_SIZE);
  expect((await ask('category=nothing')).status).toBe(400);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(Blog, 'countDocuments').mockImplementationOnce((() => { throw new Error('away'); }) as never);
  const failed = await ask('locale=en');
  expect(failed.status).toBe(500);
  expect(failed.body).not.toHaveProperty('posts');
});
