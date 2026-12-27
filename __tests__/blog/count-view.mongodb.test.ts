/** @jest-environment node */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Blog from '@/lib/models/Blog';
import { countBlogView } from '@/lib/blog/countView';

let server: MongoMemoryServer;
beforeAll(async () => { server = await MongoMemoryServer.create(); await mongoose.connect(server.getUri('views')); }, 60_000);
afterAll(async () => { await mongoose.disconnect(); await server?.stop(); }, 60_000);

it('counts a reader without calling it an edit', async () => {
  const _id = new mongoose.Types.ObjectId();
  const updatedAt = new Date('2026-08-01T10:00:00Z');
  await Blog.collection.insertOne({ _id, slug: 'guide', title: 'Guide', views: 4, updatedAt } as never);
  await countBlogView(_id);
  await countBlogView(_id);
  expect(await Blog.findById(_id).lean()).toMatchObject({ views: 6, updatedAt });
});
