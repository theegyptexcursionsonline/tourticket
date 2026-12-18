/** @jest-environment node */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Tour from '@/lib/models/Tour';
import Category from '@/lib/models/Category';
import Blog from '@/lib/models/Blog';
import Destination from '@/lib/models/Destination';
import AttractionPage from '@/lib/models/AttractionPage';
import User from '@/lib/models/user';
import HeroSettings from '@/lib/models/HeroSettings';
import { getDefaultPermissions } from '@/lib/constants/adminPermissions';

// Save hooks no longer receive a `next` callback: each one now returns or throws.
// These checks run the hooks on the in-memory database, with schema validation
// skipped where it would only report unrelated required fields.
jest.mock('@/lib/algolia', () => ({
  syncTourToAlgolia: jest.fn(),
  syncCategoryToAlgolia: jest.fn(),
  syncBlogToAlgolia: jest.fn(),
  syncDestinationToAlgolia: jest.fn(),
}));

const skipValidation = { validateBeforeSave: false } as const;
let server: MongoMemoryServer;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri(), { autoIndex: false });
}, 60_000);
afterAll(async () => {
  await mongoose.disconnect();
  await server?.stop();
});
beforeEach(async () => {
  await mongoose.connection.db!.dropDatabase();
});

describe('tour hooks', () => {
  it('rejects a group whose minimum is above its maximum', async () => {
    const tour = new Tour({ title: 'Group check', groupSize: { min: 9, max: 2 } });
    await expect(tour.validate()).rejects.toThrow('Minimum group size cannot be greater than maximum group size');
  });

  it('rejects a discount price above the original price', async () => {
    const tour = new Tour({ tenantId: 'default', title: 'Price check', originalPrice: 100, discountPrice: 150 });
    await expect(tour.save(skipValidation)).rejects.toThrow('Discount price cannot be higher than original price');
    expect(await Tour.countDocuments()).toBe(0);
  });

  it('builds a unique slug and meta text', async () => {
    const first = await new Tour({ tenantId: 'default', title: 'Admin', description: 'd'.repeat(200) }).save(skipValidation);
    const second = await new Tour({ tenantId: 'default', title: 'Admin', description: 'Short' }).save(skipValidation);
    expect(first.slug).toBe('tour-admin');
    expect(second.slug).toBe('tour-admin-1');
    expect(first.metaTitle).toBe('Admin');
    expect(first.metaDescription).toHaveLength(160);
  });
});

describe('content hooks', () => {
  it('fills the category slug and meta title', async () => {
    const category = await new Category({ tenantId: 'default', name: 'Desert Safari' }).save(skipValidation);
    expect(category.slug).toBe('desert-safari');
    expect(category.metaTitle).toBe('Desert Safari');
  });

  it('fills the blog slug and publish time', async () => {
    const blog = await new Blog({ tenantId: 'default', title: 'Nile Notes', status: 'published', excerpt: 'Short' }).save(skipValidation);
    expect(blog.slug).toBe('nile-notes');
    expect(blog.publishedAt).toBeInstanceOf(Date);
    expect(blog.metaDescription).toBe('Short');
  });

  it('fills the destination slug', async () => {
    const destination = await new Destination({ tenantId: 'default', name: 'Sharm El Sheikh' }).save(skipValidation);
    expect(destination.slug).toBe('sharm-el-sheikh');
  });

  it('fills the attraction page slug and meta title', async () => {
    const page = await new AttractionPage({ tenantId: 'default', title: 'Blue Hole', pageType: 'attraction' }).save(skipValidation);
    expect(page.slug).toBe('blue-hole');
    expect(page.metaTitle).toBe('Blue Hole');
  });
});

describe('account and settings hooks', () => {
  it('gives a staff role its default permissions and leaves customers without any', async () => {
    const staff = await new User({ email: 'qa-staff@example.test', role: 'operations', permissions: [] }).save(skipValidation);
    const customer = await new User({ email: 'qa-customer@example.test', role: 'customer', permissions: [] }).save(skipValidation);
    expect(staff.permissions).toEqual(getDefaultPermissions('operations'));
    expect(staff.permissions.length).toBeGreaterThan(0);
    expect(customer.permissions).toEqual([]);
  });

  it('keeps one active hero image and one active settings document', async () => {
    const image = (desktop: string) => ({ desktop, mobile: desktop, alt: 'Hero', isActive: false });
    const first = await new HeroSettings({ isActive: true, backgroundImages: [image('a.jpg'), image('b.jpg')] }).save(skipValidation);
    expect(first.backgroundImages[0].isActive).toBe(true);
    expect(first.currentActiveImage).toBe('a.jpg');

    await new HeroSettings({ isActive: true, backgroundImages: [image('c.jpg')] }).save(skipValidation);
    const reloaded = await HeroSettings.findById(first._id).lean();
    expect(reloaded?.isActive).toBe(false);
  });
});
