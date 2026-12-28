/** @jest-environment node */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';

import Booking from '@/lib/models/Booking';
import TripMailOptOut from '@/lib/models/TripMailOptOut';
import User from '@/lib/models/user';
import { GET, POST } from '@/app/api/unsubscribe/[token]/route';
import {
  hashGuestAddress, hasStoppedTripMails, readUnsubscribeToken, tripMailState, unsubscribeLinks, unsubscribeToken,
} from '@/lib/email/tripMailOptOut';

let server: MongoMemoryServer;
const env = { ...process.env };
const ID = () => new mongoose.Types.ObjectId();
const [guest, other, own, older, foreign, theirs, orphan] = Array.from({ length: 7 }, ID);

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  Object.assign(process.env, { MONGODB_URI: server.getUri('optout'), JWT_SECRET: 'unit-test-only-secret-of-enough-length' });
  await mongoose.connect(process.env.MONGODB_URI!);
  await TripMailOptOut.createIndexes();
}, 60_000);
afterAll(async () => { await mongoose.disconnect(); await server?.stop(); process.env = env; }, 60_000);
beforeEach(async () => {
  for (const model of [Booking, User, TripMailOptOut]) await model.collection.deleteMany({});
  await User.collection.insertMany([{ _id: guest, email: 'Amira@Example.test' }, { _id: other, email: 'omar@example.test' }] as never);
  await Booking.collection.insertMany([
    { _id: own, user: guest, tenantId: 'default', bookingReference: 'A' },
    { _id: older, user: guest, bookingReference: 'B' },
    { _id: foreign, user: guest, tenantId: 'el-gouna', bookingReference: 'C' },
    { _id: theirs, user: other, tenantId: 'default', bookingReference: 'D' },
    { _id: orphan, user: ID(), tenantId: 'default', bookingReference: 'E' },
  ] as never);
});
afterEach(() => jest.restoreAllMocks());

const at = (token: string) => ({ params: Promise.resolve({ token }) });
const address = (token: string) => `https://egypt-excursionsonline.com/api/unsubscribe/${token}`;
/** What Gmail, Apple Mail and Yahoo send when the reader presses their own button. */
const oneClick = (token: string) => POST(new NextRequest(address(token), {
  method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click',
}), at(token));
const button = (token: string, again: boolean) => POST(new NextRequest(address(token), {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ again }),
}), at(token));
const records = () => TripMailOptOut.collection.find().toArray();

it('stops the mails for that guest on this site only, and keeps no address', async () => {
  expect((await oneClick(unsubscribeToken(own))).status).toBe(200);
  expect(await hasStoppedTripMails(' amira@example.TEST ')).toBe(true);
  expect(await hasStoppedTripMails('omar@example.test')).toBe(false);
  expect(await records()).toEqual([expect.objectContaining({ tenantId: 'default', emailHash: hashGuestAddress('amira@example.test') })]);
  expect(JSON.stringify(await records())).not.toMatch(/amira/i);
  // The link in any other mail of the same guest shows it as stopped.
  expect(await tripMailState(unsubscribeToken(older))).toBe('off');
});

it('survives being used twice, and twice at the same moment', async () => {
  const token = unsubscribeToken(own);
  expect((await Promise.all([1, 2, 3, 4].map(() => oneClick(token)))).map((answer) => answer.status)).toEqual([200, 200, 200, 200]);
  expect((await oneClick(token)).status).toBe(200);
  expect(await records()).toHaveLength(1);
});

it('changes nothing when the link is only opened: mail scanners open links', async () => {
  const token = unsubscribeToken(own);
  const answer = await GET(new NextRequest(address(token)), at(token));
  expect([answer.status, answer.headers.get('location')]).toEqual([303, `/unsubscribe/${token}`]);
  expect(await tripMailState(token)).toBe('on');
  expect(await records()).toEqual([]);
});

it('lets the guest have them again', async () => {
  const token = unsubscribeToken(own);
  await button(token, false);
  expect(await (await button(token, true)).json()).toEqual({ success: true, state: 'on' });
  expect(await hasStoppedTripMails('amira@example.test')).toBe(false);
  expect((await button(token, true)).status).toBe(200);
});

it('refuses forged, damaged, foreign and orphaned links without writing', async () => {
  const good = unsubscribeToken(own);
  const find = jest.spyOn(Booking, 'findOne');
  const forged = [
    `${String(theirs)}${good.slice(24)}`, `${good.slice(0, -1)}${good.endsWith('A') ? 'B' : 'A'}`, good.slice(0, 40), `${good}A`,
    String(own), `${String(own)}${'A'.repeat(43)}`, '../../admin', '', `${good.slice(0, 24)}.${good.slice(24)}`,
  ];
  for (const token of forged) expect({ token, status: (await oneClick(token)).status }).toEqual({ token, status: 404 });
  expect(find).not.toHaveBeenCalled();
  // Genuine, but of another site or of a guest who is gone. The sign-in secret is the same on all sites.
  for (const id of [foreign, orphan, ID()]) expect((await oneClick(unsubscribeToken(id))).status).toBe(404);
  expect(await records()).toEqual([]);
});

it('says so when the database is away, instead of "stopped"', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(TripMailOptOut, 'updateOne').mockImplementation((() => Promise.reject(new Error('away'))) as never);
  expect((await oneClick(unsubscribeToken(own))).status).toBe(503);
});

it('makes links with nothing personal and no dot in them, and none without the secret', () => {
  const { page, oneClick: header } = unsubscribeLinks(own, 'https://egypt-excursionsonline.com/');
  const token = page.split('/').pop()!;
  expect(token).toMatch(/^[0-9a-f]{24}[A-Za-z0-9_-]{43}$/);
  expect(header).toBe(address(token));
  expect(readUnsubscribeToken(token)).toBe(String(own));
  const secret = process.env.JWT_SECRET;
  delete process.env.JWT_SECRET;
  expect(() => unsubscribeToken(own)).toThrow('JWT_SECRET');
  process.env.JWT_SECRET = secret;
});
