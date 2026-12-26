/** @jest-environment node */
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { MongoMemoryServer } from 'mongodb-memory-server';

// When we or the operator cancel, the customer gets back everything they paid. Run through the
// real routes and models on a real database engine; only mail and the provider's network are stood in.

type Refund = { id: string; status: string; amount: number; payment_intent: string; metadata: Record<string, string> };
type Mail = { name: string; data: Record<string, unknown> };
const mockMail: Mail[] = [];
const mockProvider = {
  intents: new Map<string, Record<string, unknown>>(),
  refunds: [] as Refund[],
  byKey: new Map<string, Refund>(),
  nextStatus: 'succeeded',
  fail: null as null | { type: string; afterSaving?: boolean; onRetrieve?: boolean },
};
const mockRefundCreate = jest.fn();
let mockSignature = '';

jest.mock('next/headers', () => ({
  headers: async () => ({ get: (name: string) => (name === 'stripe-signature' ? mockSignature : null) }),
}));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: (work: unknown) => work }));
jest.mock('@/lib/email/emailService', () => ({
  EmailService: new Proxy({}, { get: (_target, name) => async (data: Record<string, unknown>) => { mockMail.push({ name: String(name), data }); } }),
}));
jest.mock('@/lib/jwt', () => {
  const jwt = jest.requireActual('jsonwebtoken');
  return {
    signToken: async (payload: Record<string, unknown>) => jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '2h' }),
    verifyToken: async (token: string) => { try { return jwt.verify(token, process.env.JWT_SECRET); } catch { return null; } },
  };
});
jest.mock('stripe', () => {
  const Actual = jest.requireActual('stripe');
  const Client = Actual.default || Actual;
  const failure = () => Object.assign(new Error('provider'), { type: mockProvider.fail!.type });
  return {
    __esModule: true,
    default: function StripeWithoutNetwork(this: unknown, key: string, config: unknown) {
      const client = new Client(key, config);
      client.paymentIntents.retrieve = async (id: string) => {
        if (mockProvider.fail?.onRetrieve) throw failure();
        const intent = mockProvider.intents.get(id);
        if (!intent) throw Object.assign(new Error('missing'), { type: 'StripeInvalidRequestError' });
        return intent;
      };
      client.refunds.list = async ({ payment_intent }: { payment_intent: string }) => ({
        data: mockProvider.refunds.filter((refund) => refund.payment_intent === payment_intent), has_more: false,
      });
      client.refunds.retrieve = async (id: string) => mockProvider.refunds.find((refund) => refund.id === id);
      client.refunds.create = async (body: { charge: string; amount: number; metadata: Record<string, string> }, options: { idempotencyKey: string }) => {
        mockRefundCreate(body, options);
        const replay = mockProvider.byKey.get(options.idempotencyKey);
        if (replay) return replay;
        if (mockProvider.fail && !mockProvider.fail.afterSaving) throw failure();
        const payment = body.charge.replace('ch_', '');
        const gone = mockProvider.refunds.filter((r) => r.payment_intent === payment && r.status !== 'failed').reduce((sum, r) => sum + r.amount, 0);
        // The provider's own last line of defence.
        if (gone + body.amount > Number(mockProvider.intents.get(payment)!.amount_received)) {
          throw Object.assign(new Error('too much'), { type: 'StripeInvalidRequestError' });
        }
        const refund = { id: `re_${mockProvider.refunds.length + 1}`, status: mockProvider.nextStatus, amount: body.amount, payment_intent: payment, metadata: body.metadata };
        mockProvider.refunds.push(refund);
        mockProvider.byKey.set(options.idempotencyKey, refund);
        if (mockProvider.fail?.afterSaving) throw failure();
        return refund;
      };
      return client;
    },
  };
});

import dbConnect from '@/lib/dbConnect';
import Booking from '@/lib/models/Booking';
import Tour from '@/lib/models/Tour';
import User from '@/lib/models/user';
import { signToken } from '@/lib/jwt';
import { signAdminSessionToken } from '@/lib/auth/adminSession';
import { GET as previewCancel, POST as staffCancel } from '@/app/api/admin/bookings/[id]/cancel/route';
import { POST as staffRefund } from '@/app/api/admin/bookings/[id]/refund/route';
import { POST as customerCancel } from '@/app/api/bookings/[id]/cancel/route';
import { GET as reconcile } from '@/app/api/cron/refund-reconciliation/route';
import { POST as stripeWebhook } from '@/app/api/webhooks/stripe/route';

const SECRET = 'whsec_company_cancellation';
const env = { ...process.env };
let server: MongoMemoryServer;
let tourId: mongoose.Types.ObjectId;
let customer: { _id: unknown };
let staffToken: string;
let customerToken: string;
let count = 0;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  Object.assign(process.env, {
    MONGODB_URI: server.getUri('company_cancellation'), STRIPE_SECRET_KEY: 'sk_test_unit', STRIPE_WEBHOOK_SECRET: SECRET,
    JWT_SECRET: 'local-database-test-secret-0123456789abcdef', CRON_SECRET: 'local-cron-secret-0123456789abcdef',
  });
  await dbConnect();
  await Promise.all([Booking.init(), Tour.init(), User.init()]);
}, 60_000);
afterAll(async () => { await mongoose.disconnect(); await server?.stop(); process.env = env; }, 60_000);

beforeEach(async () => {
  await Promise.all((await mongoose.connection.db!.collections()).map((collection) => collection.deleteMany({})));
  mockMail.length = 0; mockProvider.refunds.length = 0; mockProvider.intents.clear(); mockProvider.byKey.clear();
  mockProvider.nextStatus = 'succeeded'; mockProvider.fail = null; mockRefundCreate.mockReset();
  for (const method of ['log', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
  tourId = (await Tour.collection.insertOne({ tenantId: 'default', title: 'Reef day', slug: 'reef-day', isPublished: true } as never)).insertedId as never;
  customer = await User.create({ firstName: 'Test', lastName: 'Guest', email: 'guest@example.test', role: 'customer' });
  const staff = await User.create({ firstName: 'Test', lastName: 'Staff', email: 'staff@example.test', password: 'unused-local-password', role: 'support', permissions: ['manageBookings'], isActive: true, twoFactorEnabled: true });
  staffToken = await signAdminSessionToken({ userId: String(staff._id), email: staff.email, firstName: 'Test', lastName: 'Staff', role: 'support', permissions: ['manageBookings'] });
  customerToken = await signToken({ sub: String(customer._id), scope: 'customer' });
});
afterEach(() => jest.restoreAllMocks());

/** Written straight to the collection, so a row can also lack fields older bookings never had. */
async function booking(fields: Record<string, unknown> = {}, days = 2) {
  count += 1;
  const paymentId = `pi_company${count}`;
  const dateString = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const row = {
    _id: new mongoose.Types.ObjectId(), tenantId: 'default', bookedAs: 'signed_in', bookingReference: `QA-${count}`, tour: tourId, user: customer._id,
    date: new Date(`${dateString}T12:00:00Z`), dateString, time: '10:00', guests: 2, adultGuests: 2, totalPrice: 108, currency: 'USD',
    status: 'Confirmed', paymentStatus: 'paid', amountPaid: 108, paymentId, paymentMethod: 'card', editHistory: [], __v: 0,
    createdAt: new Date(), updatedAt: new Date(), ...fields,
  } as Record<string, unknown>;
  for (const key of Object.keys(row)) if (row[key] === undefined) delete row[key];
  await Booking.collection.insertOne(row as never);
  if (String(row.paymentId).startsWith('pi_') && !mockProvider.intents.has(String(row.paymentId))) pay(String(row.paymentId), Number(fields.totalPrice ?? 108));
  return String(row._id);
}
function pay(id: string, amount: number, extra = {}) {
  mockProvider.intents.set(id, { id, status: 'succeeded', currency: 'usd', amount: amount * 100, amount_received: amount * 100, latest_charge: `ch_${id}`, ...extra });
}
const row = (id: string) => Booking.findById(id).lean().then((found) => found!);
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const request = (id: string, body?: unknown, token = staffToken) => new NextRequest(`https://example.test/api/admin/bookings/${id}/cancel`, {
  method: body ? 'POST' : 'GET', ...(body ? { body: JSON.stringify(body) } : {}),
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
});
const preview = async (id: string) => (await previewCancel(request(id), params(id))).json();
const send = async (id: string, body: unknown, token?: string) => {
  const response = await staffCancel(request(id, body, token), params(id));
  return { status: response.status, body: await response.json() };
};
const weCancel = (id: string, expectedAmount: number) => send(id, { cancelledBy: 'company', reason: 'The boat is out of service', expectedAmount });
const returned = () => mockProvider.refunds.filter((refund) => refund.status === 'succeeded').reduce((sum, refund) => sum + refund.amount, 0) / 100;
async function deliver(type: string, object: unknown) {
  const body = JSON.stringify({ id: `evt_${Math.random()}`, object: 'event', type, created: Math.floor(Date.now() / 1000), data: { object } });
  const Stripe = jest.requireActual('stripe');
  mockSignature = (Stripe.default || Stripe).webhooks.generateTestHeaderString({ payload: body, secret: SECRET });
  return stripeWebhook(new Request('https://example.test/api/webhooks/stripe', { method: 'POST', body }));
}

describe('we cancel', () => {
  it.each([0.5, 2, 5, 30])('returns everything paid, fees included, %s days before departure', async (days) => {
    const id = await booking({}, days);
    expect((await preview(id)).company).toEqual({ paid: 108, alreadyRefunded: 0, amount: 108, method: 'card' });
    expect(mockRefundCreate).not.toHaveBeenCalled();
    expect(await weCancel(id, 108)).toMatchObject({ status: 200, body: { success: true, refundStatus: 'succeeded', refundAmount: 108, cancelledBy: 'company' } });
    expect(await row(id)).toMatchObject({
      status: 'Cancelled', cancelledBy: 'company', refundKind: 'company_cancel', refundState: 'succeeded', refundAmount: 108,
      refundReason: 'The boat is out of service', refundPolicyVersion: 'eeo-company-cancellation-v1',
    });
    expect((await row(id)).refundActor).toMatch(/^admin:/);
    expect(returned()).toBe(108);
    const told = mockMail.filter((mail) => mail.name === 'sendCancellationConfirmation');
    expect(told).toHaveLength(1);
    expect(told[0].data).toMatchObject({ cancelledBy: 'company', refundAmount: '$108.00', cancellationReason: 'The boat is out of service' });
  });

  it('returns what was charged after a discount code, not the price before it', async () => {
    const id = await booking({ totalPrice: 97.2, amountPaid: 97.2, discountCode: 'SAVE10', discountAmount: 10.8 });
    await weCancel(id, 97.2);
    expect(returned()).toBe(97.2);
  });

  it('returns only the rest when part of the money already went back, and ignores late messages about that part', async () => {
    // The first refund is half, so its amount alone cannot tell the two apart.
    const id = await booking({}, 10);
    expect((await staffRefund(request(id, { type: 'partial', amount: 54, reason: 'One guest left' }), params(id))).status).toBe(200);
    expect(await row(id)).toMatchObject({ status: 'Partial_Refund', refundAmount: 54 });
    const first = { ...mockProvider.refunds[0] };
    expect((await preview(id)).company).toEqual({ paid: 108, alreadyRefunded: 54, amount: 54, method: 'card' });

    mockProvider.nextStatus = 'pending';
    expect((await weCancel(id, 54)).status).toBe(202);
    // Repeats of the first refund while the second is still on its way.
    expect((await deliver('refund.updated', first)).status).toBe(200);
    expect((await deliver('charge.refunded', { id: 'ch_x', object: 'charge', payment_intent: first.payment_intent, amount_refunded: 5400, metadata: {} })).status).toBe(200);
    expect(await row(id)).toMatchObject({ status: 'Partial_Refund', refundState: 'pending', refundAmount: 54 });

    mockProvider.refunds[1].status = 'succeeded';
    for (let i = 0; i < 3; i += 1) expect((await deliver('refund.updated', mockProvider.refunds[1])).status).toBe(200);
    expect((await deliver('refund.updated', first)).status).toBe(200);
    expect(await row(id)).toMatchObject({ status: 'Cancelled', cancelledBy: 'company', refundState: 'succeeded', refundAmount: 108, refundPreviousAmount: 54, refundEarlierProviderIds: ['re_1'] });
    expect(returned()).toBe(108);
    const told = mockMail.filter((mail) => mail.name === 'sendCancellationConfirmation');
    expect(told).toHaveLength(1);
    expect(told[0].data).toMatchObject({ refundAmount: '$54.00', earlierRefundAmount: '$54.00' });
  });

  it('counts a refund made in the provider dashboard that the booking never heard about', async () => {
    const id = await booking();
    const payment = String((await row(id)).paymentId);
    mockProvider.refunds.push({ id: 're_dash', status: 'succeeded', amount: 3000, payment_intent: payment, metadata: {} });
    expect((await preview(id)).company).toMatchObject({ amount: 78, alreadyRefunded: 30 });
    await weCancel(id, 78);
    expect(returned()).toBe(108);
    expect(await row(id)).toMatchObject({ status: 'Cancelled', refundAmount: 108 });
  });

  it('keeps two bookings on one payment apart, and stops when a refund on it names neither', async () => {
    pay('pi_shared', 200);
    const a = await booking({ paymentId: 'pi_shared', paymentItemIndex: 0, totalPrice: 120, amountPaid: 120 });
    const b = await booking({ paymentId: 'pi_shared', paymentItemIndex: 1, totalPrice: 80, amountPaid: 80 });
    await weCancel(a, 120);
    expect(await row(a)).toMatchObject({ status: 'Cancelled', refundAmount: 120 });
    expect(await row(b)).toMatchObject({ status: 'Confirmed' });
    mockProvider.refunds.push({ id: 're_dash', status: 'succeeded', amount: 1000, payment_intent: 'pi_shared', metadata: {} });
    expect((await preview(b)).company.error).toMatch(/shared payment/);
    expect(await weCancel(b, 80)).toMatchObject({ status: 409, body: { code: 'REFUND_NEEDS_REVIEW' } });
    expect(await row(b)).toMatchObject({ status: 'Confirmed' });
  });

  it('has nothing to refund on a pay-later or unpaid booking, and says so', async () => {
    const id = await booking({ paymentMethod: 'pay_later', paymentId: 'PAYLATER-1', paymentStatus: 'pending', amountPaid: 0, status: 'Pending' });
    expect((await preview(id)).company).toMatchObject({ amount: 0, method: 'none' });
    expect(await weCancel(id, 0)).toMatchObject({ status: 200, body: { refundStatus: 'not_required', refundAmount: 0 } });
    expect(await row(id)).toMatchObject({ status: 'Cancelled', cancelledBy: 'company', refundAmount: 0 });
    expect(mockRefundCreate).not.toHaveBeenCalled();
    expect(mockMail.find((mail) => mail.name === 'sendCancellationConfirmation')!.data).toMatchObject({ refundAmount: undefined, refundToArrange: undefined });
  });

  it.each([['paid in full', 108, 'paid', 108], ['part paid', 40, 'pending', 40]])('leaves a cash booking %s for staff to return by hand', async (_label, amountPaid, paymentStatus, due) => {
    const id = await booking({ paymentMethod: 'cash', paymentId: 'MANUAL-1', amountPaid, paymentStatus });
    expect((await preview(id)).company).toMatchObject({ amount: due, method: 'manual' });
    expect((await weCancel(id, due)).body).toMatchObject({ refundStatus: 'manual_required', refundRequestedAmount: due, refundAmount: 0 });
    expect(mockRefundCreate).not.toHaveBeenCalled();
    expect(mockMail.find((mail) => mail.name === 'sendCancellationConfirmation')!.data).toMatchObject({ refundToArrange: `$${due.toFixed(2)}` });
  });

  it('works for an old booking without payment fields', async () => {
    const id = await booking({ paymentStatus: undefined, amountPaid: undefined, dateString: undefined, editHistory: undefined });
    await weCancel(id, 108);
    expect(returned()).toBe(108);
  });

  it('refunds once when pressed twice together and once more afterwards', async () => {
    const id = await booking();
    const results = await Promise.all([weCancel(id, 108), weCancel(id, 108)]);
    expect(results.some((result) => result.status === 200)).toBe(true);
    expect((await weCancel(id, 108)).status).toBe(200);
    expect(returned()).toBe(108);
    expect(mockProvider.refunds).toHaveLength(1);
    expect(mockMail.filter((mail) => mail.name === 'sendCancellationConfirmation')).toHaveLength(1);
  });

  it('refuses an amount staff were not shown', async () => {
    const id = await booking();
    expect(await weCancel(id, 54)).toMatchObject({ status: 409, body: { code: 'REFUND_AMOUNT_CHANGED' } });
    expect(mockRefundCreate).not.toHaveBeenCalled();
    expect(await row(id)).toMatchObject({ status: 'Confirmed' });
  });
});

describe('when the provider fails', () => {
  it('changes nothing when it cannot be reached at the start', async () => {
    const id = await booking();
    mockProvider.fail = { type: 'StripeConnectionError', onRetrieve: true };
    expect((await preview(id)).company.error).toMatch(/could not be reached/);
    expect((await weCancel(id, 108)).status).toBe(503);
    const stored = await row(id);
    expect(stored.status).toBe('Confirmed');
    expect(stored.refundState).toBeUndefined();
  });

  it('keeps the booking when the refund is rejected, then succeeds on a second try with the earlier part still counted', async () => {
    const id = await booking({}, 10);
    await staffRefund(request(id, { type: 'partial', amount: 20 }), params(id));
    mockProvider.fail = { type: 'StripeInvalidRequestError' };
    expect((await weCancel(id, 88)).status).toBe(502);
    expect(await row(id)).toMatchObject({ status: 'Partial_Refund', refundState: 'failed', refundAmount: 20 });
    mockProvider.fail = null;
    expect((await preview(id)).company).toMatchObject({ amount: 88, alreadyRefunded: 20 });
    expect((await weCancel(id, 88)).status).toBe(200);
    expect(await row(id)).toMatchObject({ status: 'Cancelled', refundAmount: 108 });
    expect(returned()).toBe(108);
  });

  it('finishes a refund whose answer was lost, through the scheduled check, without a second refund', async () => {
    const id = await booking();
    mockProvider.fail = { type: 'StripeConnectionError', afterSaving: true };
    expect((await weCancel(id, 108)).status).toBe(503);
    expect(await row(id)).toMatchObject({ status: 'Confirmed', refundState: 'pending' });
    expect((await preview(id)).inProgress).toBe(true);
    mockProvider.fail = null;
    const response = await reconcile(new NextRequest('https://example.test/api/cron/refund-reconciliation', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
    expect(response.status).toBe(200);
    expect(await row(id)).toMatchObject({ status: 'Cancelled', cancelledBy: 'company', refundAmount: 108 });
    expect(mockProvider.refunds).toHaveLength(1);
  });
});

describe('who may do it, and what never changes', () => {
  it('refuses customers, signed-out visitors and staff without booking rights', async () => {
    const id = await booking();
    const other = await User.create({ firstName: 'Test', lastName: 'Writer', email: 'writer@example.test', password: 'unused-local-password', role: 'content', permissions: ['manageContent'], isActive: true, twoFactorEnabled: true });
    const writer = await signAdminSessionToken({ userId: String(other._id), email: other.email, firstName: 'Test', lastName: 'Writer', role: 'content', permissions: ['manageContent'] });
    for (const token of [customerToken, 'nothing', writer]) {
      expect([401, 403]).toContain((await send(id, { cancelledBy: 'company', reason: 'x', expectedAmount: 108 }, token)).status);
      expect([401, 403]).toContain((await previewCancel(request(id, undefined, token), params(id))).status);
    }
    expect(await row(id)).toMatchObject({ status: 'Confirmed' });
    expect(mockRefundCreate).not.toHaveBeenCalled();
  });

  it.each([[5, 54, 50], [10, 108, 100]])('keeps the published scale for the customer %s days before, whatever they send', async (days, amount) => {
    const id = await booking({}, days);
    const response = await customerCancel(request(id, { reason: 'Plans changed', cancelledBy: 'company', kind: 'company_cancel', expectedAmount: 108 }, customerToken), params(id));
    expect(response.status).toBe(200);
    expect(await row(id)).toMatchObject({ status: 'Cancelled', cancelledBy: 'customer', refundKind: 'customer_cancel', refundAmount: amount });
    expect(returned()).toBe(amount);
  });

  it('still closes customer cancellation 24 hours before departure', async () => {
    const id = await booking({}, 0);
    expect((await customerCancel(request(id, { cancelledBy: 'company' }, customerToken), params(id))).status).toBe(409);
    expect(await row(id)).toMatchObject({ status: 'Confirmed' });
  });

  it('applies the published scale when staff cancel because the customer asked', async () => {
    const id = await booking({}, 5);
    expect((await preview(id)).customer).toEqual({ amount: 54, percentage: 50, method: 'card' });
    expect(await send(id, { cancelledBy: 'customer', reason: 'Asked by phone' })).toMatchObject({ status: 200, body: { refundAmount: 54 } });
    expect(await row(id)).toMatchObject({ cancelledBy: 'customer', refundKind: 'admin_cancel' });
  });

  it('asks who is cancelling, why, and for a reviewed amount', async () => {
    const id = await booking();
    expect((await send(id, { reason: 'Old page' })).body.code).toBe('CANCELLED_BY_REQUIRED');
    expect((await send(id, { cancelledBy: 'company', expectedAmount: 108 })).body.code).toBe('CANCELLATION_REASON_REQUIRED');
    expect((await send(id, { cancelledBy: 'company', reason: 'x' })).body.code).toBe('REFUND_AMOUNT_NOT_REVIEWED');
    expect(await row(id)).toMatchObject({ status: 'Confirmed' });
  });

  it.each([
    ['cancelled by staff before this rule, nothing returned', { status: 'Cancelled', refundState: 'not_required', refundKind: 'admin_cancel', refundAmount: 0 }],
    ['cancelled by the customer at half', { status: 'Cancelled', refundState: 'succeeded', refundKind: 'customer_cancel', refundAmount: 54 }],
    ['cancelled with no refund record', { status: 'Cancelled' }],
    ['part-refunded after it was cancelled', { status: 'Partial_Refund', refundState: 'succeeded', refundKind: 'admin_partial', refundSourceStatus: 'Cancelled', refundAmount: 20 }],
    ['refunded in full', { status: 'Refunded', refundState: 'succeeded', refundKind: 'admin_full', refundAmount: 108 }],
    ['completed', { status: 'Completed' }],
  ])('leaves a booking %s exactly as it is', async (_label, fields) => {
    const id = await booking(fields);
    const before = await row(id);
    expect((await weCancel(id, 108)).status).toBe(409);
    expect((await preview(id)).company.error).toBeTruthy();
    expect(await row(id)).toEqual(before);
    expect(mockRefundCreate).not.toHaveBeenCalled();
    expect(mockMail).toHaveLength(0);
  });

  it('stops when the card was charged more than the booking records', async () => {
    const id = await booking();
    pay(String((await row(id)).paymentId), 150);
    expect((await weCancel(id, 108)).body.code).toBe('PAYMENT_AMOUNT_MISMATCH');
    expect(await row(id)).toMatchObject({ status: 'Confirmed' });
  });
});
