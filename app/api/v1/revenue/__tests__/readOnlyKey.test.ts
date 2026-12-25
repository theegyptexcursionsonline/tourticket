/** @jest-environment node */
import { createHash, createHmac, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import Booking from '@/lib/models/Booking';
import RevenueMachineNonce from '@/lib/models/RevenueMachineNonce';
import RevenuePriceExecution from '@/lib/models/RevenuePriceExecution';
import Tour from '@/lib/models/Tour';

jest.mock('@/lib/dbConnect', () => ({ __esModule: true, default: jest.fn(async () => undefined) }));

import { GET as bookings } from '../bookings/route';
import { GET as catalog } from '../catalog/route';
import { GET as departures } from '../departures/route';
import { GET as execution } from '../prices/[executionId]/route';
import { POST as rollback } from '../prices/[executionId]/rollback/route';
import { POST as apply } from '../prices/apply/route';
import { GET as effective } from '../prices/effective/route';

const ID = 'reader';
const SECRET = 'r'.repeat(64);
const PATH = '/api/v1/revenue';
const tourId = new mongoose.Types.ObjectId();
const params = { params: Promise.resolve({ executionId: 'no-such-execution' }) };
const originalEnv = { ...process.env };
let server: MongoMemoryServer;

/** Signs a request the way RevenuePilot does. */
function signed(path: string, { method = 'GET', body = '', secret = SECRET, keyId = ID, at = Date.now(), nonce = randomUUID() as string } = {}) {
  const url = new URL(`https://www.qa.invalid${PATH}${path}`);
  const canonical = [at, nonce, method, `${url.pathname}${url.search}`, createHash('sha256').update(body).digest('hex')].join('\n');
  return new NextRequest(url, {
    method, ...(body ? { body } : {}),
    headers: { 'x-rp-key-id': keyId, 'x-rp-timestamp': String(at), 'x-rp-nonce': nonce, 'x-rp-signature': createHmac('sha256', secret).update(canonical).digest('hex'), 'idempotency-key': 'qa-idempotency-key-0001' },
  });
}
const code = async (response: Response) => (await response.json()).error?.code;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri(), { autoIndex: false });
  await RevenueMachineNonce.createIndexes();
  await Tour.collection.insertOne({
    _id: tourId, tenantId: 'default', title: 'QA tour', slug: 'qa-tour', isPublished: true, discountPrice: 50, bookingOptions: [],
    availability: { type: 'daily', availableDays: [0, 1, 2, 3, 4, 5, 6], slots: [{ time: '10:00', capacity: 10 }] }, updatedAt: new Date(),
  } as any);
  await Booking.collection.insertOne({ tour: tourId, tenantId: 'default', date: new Date('2027-01-05T00:00:00Z'), time: '10:00', adultGuests: 2, totalPrice: 100, currency: 'USD', status: 'Confirmed', createdAt: new Date(), updatedAt: new Date() } as any);
});
afterAll(async () => { await mongoose.disconnect(); await server?.stop(); });
beforeEach(() => {
  process.env.REVENUEPILOT_READ_KEYS = `${ID}:${SECRET}`;
  process.env.REVENUEPILOT_HMAC_KEYS = `primary:${'m'.repeat(32)}`;
  // The worst case on purpose: everything that could let this key write is open.
  process.env.REVENUEPILOT_HMAC_SCOPES = `primary=read|write,${ID}=read|write`;
  process.env.REVENUEPILOT_PRICING_API_ENABLED = 'true';
  process.env.REVENUEPILOT_ALLOWED_TOUR_IDS = String(tourId);
});
afterEach(() => { process.env = { ...originalEnv }; });

describe('a read-only RevenuePilot key', () => {
  it('reads all five read routes', async () => {
    const tours = await catalog(signed('/catalog'));
    expect(tours.status).toBe(200);
    expect((await tours.json()).tours).toHaveLength(1);

    const booked = await bookings(signed('/bookings?limit=10'));
    expect(booked.status).toBe(200);
    expect((await booked.json()).bookings).toHaveLength(1);

    const days = await departures(signed('/departures?from=2027-01-05&to=2027-01-06'));
    expect(days.status).toBe(200);
    expect((await days.json()).departures.length).toBeGreaterThan(0);

    const price = await effective(signed(`/prices/effective?tourId=${tourId}&optionKey=standard&date=2027-01-05&time=10:00`));
    expect({ status: price.status, body: await price.json() }).toMatchObject({ status: 200, body: { effective: { currency: 'USD' } } });

    // Past the key check and on to the lookup, which has no such record.
    const missing = await execution(signed('/prices/no-such-execution'), params);
    expect([missing.status, await code(missing)]).toEqual([404, 'EXECUTION_NOT_FOUND']);
  });

  it('cannot apply or roll back a price even with price writing switched on', async () => {
    const body = JSON.stringify({ tenantId: 'default', target: { tourId: String(tourId) } });
    for (const response of [
      await apply(signed('/prices/apply', { method: 'POST', body })),
      await rollback(signed('/prices/no-such-execution/rollback', { method: 'POST', body }), params),
    ]) expect([response.status, await code(response)]).toEqual([403, 'MACHINE_SCOPE_FORBIDDEN']);
    expect(await RevenuePriceExecution.countDocuments({})).toBe(0);
  });

  it('refuses a wrong secret, an old clock and a repeated request', async () => {
    expect((await catalog(signed('/catalog', { secret: 'x'.repeat(64) }))).status).toBe(401);
    expect((await catalog(signed('/catalog', { at: Date.now() - 5 * 60 * 1000 - 1000 }))).status).toBe(401);
    const nonce = randomUUID();
    expect((await catalog(signed('/catalog', { nonce }))).status).toBe(200);
    const again = await catalog(signed('/catalog', { nonce }));
    expect([again.status, await code(again)]).toEqual([409, 'MACHINE_REPLAY']);
  });

  it('is refused once the setting is removed', async () => {
    delete process.env.REVENUEPILOT_READ_KEYS;
    expect((await catalog(signed('/catalog'))).status).toBe(401);
  });
});
