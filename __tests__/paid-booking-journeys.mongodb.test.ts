/** @jest-environment node */
import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { MongoMemoryServer } from 'mongodb-memory-server';

// The journeys that take money, run through the real routes, models and connection code on a real
// database engine. Only two things are replaced: the mail sender (so nothing is sent and every
// send is counted) and the payment provider's network calls. Payment events carry a real signature.

const mockMail: string[] = [];
const mockRefundCreate = jest.fn();
const mockIntentRetrieve = jest.fn();
let mockSignature = '';

jest.mock('next/headers', () => ({
  headers: async () => ({ get: (name: string) => (name === 'stripe-signature' ? mockSignature : null) }),
}));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: (work: unknown) => work }));
jest.mock('@/lib/email/emailService', () => ({
  EmailService: new Proxy({}, { get: (_target, name) => async () => { mockMail.push(String(name)); } }),
}));
jest.mock('@/lib/algolia', () => ({
  syncTourToAlgolia: jest.fn(async () => undefined),
  deleteTourFromAlgolia: jest.fn(async () => undefined),
}));
// The token library ships as an ES module, which this runner cannot load; the other installed
// signer issues real, verified, expiring tokens in its place.
jest.mock('@/lib/jwt', () => {
  const jwt = jest.requireActual('jsonwebtoken');
  return {
    signToken: async (payload: Record<string, unknown>, options?: { expiresIn?: string }) =>
      jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: options?.expiresIn || '2h' }),
    verifyToken: async (token: string) => {
      try { return jwt.verify(token, process.env.JWT_SECRET); } catch { return null; }
    },
  };
});
jest.mock('stripe', () => {
  const Actual = jest.requireActual('stripe');
  const Client = Actual.default || Actual;
  return {
    __esModule: true,
    default: function StripeWithoutNetwork(this: unknown, key: string, config: unknown) {
      const client = new Client(key, config);
      client.refunds.create = (...args: unknown[]) => mockRefundCreate(...args);
      client.paymentIntents.retrieve = (...args: unknown[]) => mockIntentRetrieve(...args);
      return client;
    },
  };
});

import dbConnect from '@/lib/dbConnect';
import Booking from '@/lib/models/Booking';
import Tour from '@/lib/models/Tour';
import User from '@/lib/models/user';
import CheckoutInventoryHold from '@/lib/models/CheckoutInventoryHold';
import CheckoutInventoryLease from '@/lib/models/CheckoutInventoryLease';
import { bindInventoryHoldsToPayment, createInventoryHolds, releaseInventoryHolds } from '@/lib/checkout/inventoryHolds';
import {
  commitMobileCommerceHold, createMobileCommerceHold, createMobileCommerceQuote,
  MOBILE_COMMERCE_CONTRACT,
} from '@/lib/checkout/mobileCommerce';
import { signToken } from '@/lib/jwt';
import { signAdminSessionToken } from '@/lib/auth/adminSession';
import { POST as stripeWebhook } from '@/app/api/webhooks/stripe/route';
import { POST as cancelBooking } from '@/app/api/bookings/[id]/cancel/route';
import { POST as customerLogin } from '@/app/api/auth/login/route';
import { POST as adminLogin } from '@/app/api/admin/login/route';
import { PUT as saveTour } from '@/app/api/admin/tours/[id]/route';

const WEBHOOK_SECRET = 'whsec_local_database_test';
const DATE = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
const TIME = '10:00';
const env = { ...process.env };
let server: MongoMemoryServer;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  Object.assign(process.env, {
    MONGODB_URI: server.getUri('journeys'),
    STRIPE_SECRET_KEY: 'sk_test_unit',
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    JWT_SECRET: 'local-database-test-secret-0123456789abcdef',
    ABUSE_LIMIT_HASH_SECRET: 'local-database-test-limit-0123456789abcdef',
  });
  await dbConnect();
  await Promise.all([Booking.init(), Tour.init(), User.init(), CheckoutInventoryHold.init(), CheckoutInventoryLease.init()]);
}, 60_000);
afterAll(async () => {
  await mongoose.disconnect();
  await server?.stop();
  process.env = env;
}, 60_000);
beforeEach(async () => {
  // Clears the rows and keeps the unique indexes the money paths rely on.
  await Promise.all((await mongoose.connection.db!.collections()).map((collection) => collection.deleteMany({})));
  mockMail.length = 0;
  mockRefundCreate.mockReset().mockImplementation(async (body: { amount?: number }) => ({ id: 're_1', status: 'succeeded', amount: body.amount }));
  mockIntentRetrieve.mockReset();
  for (const method of ['log', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

async function tour(capacity = 10) {
  const { insertedId } = await Tour.collection.insertOne({
    tenantId: 'default', title: 'Database journey tour', slug: `database-journey-${new mongoose.Types.ObjectId()}`,
    description: 'A tour used only by this test.', duration: '4 hours', discountPrice: 50, originalPrice: 60,
    image: 'https://example.test/tour.jpg', isPublished: true, bookingOptions: [], bookingCutoffMinutes: 0,
    destination: new mongoose.Types.ObjectId(), category: [new mongoose.Types.ObjectId()],
    availability: { type: 'daily', availableDays: [0, 1, 2, 3, 4, 5, 6], slots: [{ time: TIME, capacity }] },
    createdAt: new Date(), updatedAt: new Date(),
  });
  return String(insertedId);
}
const cartItem = (tourId: string, quantity = 2) => ({
  _id: tourId, selectedDate: DATE, selectedTime: TIME, quantity, childQuantity: 0, infantQuantity: 0,
  selectedBookingOption: { pricingKey: 'standard' },
});
const keyFor = (seed: string) => createHash('sha256').update(seed).digest('hex');

/** One paid checkout: seats held and bound to the payment, then the provider's signed success event. */
function paidEvent(tourId: string, paymentId: string, binding: string, type = 'payment_intent.succeeded') {
  return {
    id: `evt_${paymentId}`, object: 'event', type, created: Math.floor(Date.now() / 1000) - 5,
    data: { object: {
      id: paymentId, object: 'payment_intent', amount: 10800, amount_received: 10800, currency: 'usd', status: 'succeeded', livemode: false,
      metadata: {
        has_booking_data: 'true', quote_binding: binding, pricing_total: '108', pricing_subtotal: '100', tour_count: '1',
        customer_email: 'guest@example.test', customer_first_name: 'Test', customer_last_name: 'Guest',
        cart_data: JSON.stringify([{ t: tourId, d: DATE, tm: TIME, a: 2, c: 0, n: 0, ok: 'standard', bo: 'standard-default', bp: 50, gp: { adult: 50, child: 25, infant: 0 } }]),
      },
    } },
  };
}
async function deliver(event: unknown) {
  const body = JSON.stringify(event);
  const Stripe = jest.requireActual('stripe');
  mockSignature = (Stripe.default || Stripe).webhooks.generateTestHeaderString({ payload: body, secret: WEBHOOK_SECRET });
  return stripeWebhook(new Request('https://example.test/api/webhooks/stripe', { method: 'POST', body }));
}
async function heldPayment(tourId: string, paymentId: string) {
  const binding = keyFor(paymentId);
  await createInventoryHolds({ reservationKey: binding, cart: [cartItem(tourId)] });
  await bindInventoryHoldsToPayment(binding, paymentId);
  return binding;
}

describe('paid booking confirmation', () => {
  it('turns one payment into one confirmed booking, however often the event is repeated', async () => {
    const tourId = await tour();
    const binding = await heldPayment(tourId, 'pi_repeat');
    const event = paidEvent(tourId, 'pi_repeat', binding);
    for (let delivery = 0; delivery < 3; delivery += 1) expect((await deliver(event)).status).toBe(200);
    const bookings = await Booking.find({ paymentId: 'pi_repeat' }).lean();
    expect(bookings).toHaveLength(1);
    expect(bookings[0]).toMatchObject({ status: 'Confirmed', paymentStatus: 'paid', totalPrice: 108, amountPaid: 108, guests: 2, tenantId: 'default' });
    const hold = await CheckoutInventoryHold.findOne({ paymentIntentId: 'pi_repeat' }).lean();
    expect(hold).toMatchObject({ state: 'converted' });
    expect(String(hold!.convertedBookingId)).toBe(String(bookings[0]._id));
    expect(mockMail.filter((name) => name === 'sendBookingConfirmation')).toHaveLength(1);
    expect(mockRefundCreate).not.toHaveBeenCalled();
  });

  it('still makes one booking when the same event arrives several times at once', async () => {
    const tourId = await tour();
    const event = paidEvent(tourId, 'pi_race', await heldPayment(tourId, 'pi_race'));
    const statuses = (await Promise.all([deliver(event), deliver(event), deliver(event)])).map((response) => response.status);
    expect(statuses).toEqual([200, 200, 200]);
    expect(await Booking.countDocuments({ paymentId: 'pi_race' })).toBe(1);
    expect(mockMail.filter((name) => name === 'sendBookingConfirmation')).toHaveLength(1);
    expect(mockRefundCreate).not.toHaveBeenCalled();
  });

  it('confirms a booking the checkout left pending and records the amount from the booking', async () => {
    const tourId = await tour();
    const event = paidEvent(tourId, 'pi_pending', await heldPayment(tourId, 'pi_pending'));
    const user = await User.create({ firstName: 'Test', lastName: 'Guest', email: 'guest@example.test', role: 'customer', isGuestProfile: true });
    await Booking.create({
      bookingReference: 'QA-PENDING', tour: tourId, user: user._id, date: new Date(`${DATE}T00:00:00Z`), dateString: DATE, time: TIME,
      guests: 2, adultGuests: 2, totalPrice: 108, status: 'Pending', paymentStatus: 'pending', paymentId: 'pi_pending', paymentItemIndex: 0,
    });
    expect((await deliver(event)).status).toBe(200);
    const confirmed = await Booking.findOne({ paymentId: 'pi_pending' }).lean();
    expect(confirmed).toMatchObject({ status: 'Confirmed', paymentStatus: 'paid', amountPaid: 108, paymentConfirmedBy: 'stripe:pi_pending' });
    expect((await deliver(event)).status).toBe(200);
    const again = await Booking.find({ paymentId: 'pi_pending' }).lean();
    expect(again).toHaveLength(1);
    expect(again[0].paymentConfirmedAt).toEqual(confirmed!.paymentConfirmedAt);
    expect(mockMail.filter((name) => name === 'sendBookingConfirmation')).toHaveLength(1);
  });

  it('never revives a cancelled booking and refuses an unsigned event', async () => {
    const tourId = await tour();
    const event = paidEvent(tourId, 'pi_cancelled', await heldPayment(tourId, 'pi_cancelled'));
    await deliver(event);
    await Booking.updateOne({ paymentId: 'pi_cancelled' }, { $set: { status: 'Cancelled' } });
    expect((await deliver(event)).status).toBe(200);
    expect(await Booking.findOne({ paymentId: 'pi_cancelled' }).lean()).toMatchObject({ status: 'Cancelled' });
    mockSignature = 't=1,v1=forged';
    const forged = await stripeWebhook(new Request('https://example.test', { method: 'POST', body: JSON.stringify(event) }));
    expect(forged.status).toBe(400);
  });
});

describe('seat holds', () => {
  it('never gives out more seats than the departure has when checkouts arrive together', async () => {
    const tourId = await tour(4);
    const attempts = await Promise.allSettled([1, 2, 3, 4, 5].map((n) =>
      createInventoryHolds({ reservationKey: keyFor(`hold-${n}`), cart: [cartItem(tourId)] })));
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(2);
    for (const attempt of attempts) if (attempt.status === 'rejected') expect(attempt.reason.code).toBe('INVENTORY_UNAVAILABLE');
    expect(await CheckoutInventoryHold.countDocuments({ state: 'active' })).toBe(2);
  });

  it('returns the original hold on a retry and frees the seats when it is released', async () => {
    const tourId = await tour(2);
    const reservationKey = keyFor('retry');
    const [first] = await createInventoryHolds({ reservationKey, cart: [cartItem(tourId)] });
    const [second] = await createInventoryHolds({ reservationKey, cart: [cartItem(tourId)] });
    expect(String(second!._id)).toBe(String(first!._id));
    await expect(createInventoryHolds({ reservationKey: keyFor('other'), cart: [cartItem(tourId)] })).rejects.toMatchObject({ code: 'INVENTORY_UNAVAILABLE' });
    expect(await releaseInventoryHolds({ reservationKey, reason: 'test' })).toBe(1);
    await expect(createInventoryHolds({ reservationKey: keyFor('other'), cart: [cartItem(tourId)] })).resolves.toHaveLength(1);
  });
});

describe('app checkout', () => {
  it('quotes, holds and commits once, and a repeated commit changes nothing', async () => {
    const tourId = await tour();
    const target = {
      contractVersion: MOBILE_COMMERCE_CONTRACT, tenantId: 'default', tourId, pricingKey: 'standard', date: DATE, time: TIME,
      guests: { adults: 2, children: 0, infants: 0 }, addOns: [], idempotencyKey: '0b0e7c1e-0000-4000-8000-000000000001',
    };
    const { quote, quoteToken } = await createMobileCommerceQuote(target);
    const held = await createMobileCommerceHold({ ...target, quoteToken, quoteVersion: quote.quoteVersion });
    expect(held.status).toBe('active');
    const amount = held.paymentBinding.amountMinor;
    const user = await User.create({ firstName: 'Test', lastName: 'Guest', email: 'app@example.test', role: 'customer' });
    const booking = await Booking.create({
      bookingReference: 'QA-APP', tour: tourId, user: user._id, date: new Date(`${DATE}T00:00:00Z`), dateString: DATE, time: TIME,
      guests: 2, adultGuests: 2, totalPrice: amount / 100, amountPaid: amount / 100, currency: 'USD', status: 'Pending', source: 'app',
      paymentStatus: 'paid', paymentId: 'pi_app', paymentItemIndex: 0, paymentConfirmedBy: 'stripe:pi_app', paymentConfirmedAt: new Date(),
      selectedBookingOption: { id: 'standard-default', pricingKey: 'standard', title: 'Standard', price: 50 },
      inventoryReservationFailureCode: 'EARLIER_FAILURE',
    });
    const request = { ...target, quoteVersion: quote.quoteVersion, holdToken: held.holdToken, paymentIntentId: 'pi_app', bookingId: String(booking._id) };
    const dependencies = { retrievePaymentIntent: async () => ({
      id: 'pi_app', status: 'succeeded' as const, amount, amount_received: amount, currency: 'usd', livemode: false, metadata: held.paymentBinding.metadata,
    }) };
    await expect(commitMobileCommerceHold(request, dependencies)).resolves.toMatchObject({ status: 'converted', alreadyCommitted: false });
    const first = await Booking.findById(booking._id).lean();
    expect(first).toMatchObject({ status: 'Confirmed', inventoryReservationState: 'converted' });
    expect(first).not.toHaveProperty('inventoryReservationFailureCode');
    await expect(commitMobileCommerceHold(request, dependencies)).resolves.toMatchObject({ alreadyCommitted: true });
    expect((await Booking.findById(booking._id).lean())!.inventoryReservationFinalizedAt).toEqual(first!.inventoryReservationFinalizedAt);
    expect(await CheckoutInventoryHold.countDocuments({ state: 'converted', paymentIntentId: 'pi_app' })).toBe(1);
  });
});

describe('customer cancellation', () => {
  it('refunds once and tells the customer once, even when the request is sent twice together', async () => {
    const tourId = await tour();
    await deliver(paidEvent(tourId, 'pi_refund', await heldPayment(tourId, 'pi_refund')));
    const booking = (await Booking.findOne({ paymentId: 'pi_refund' }).lean())!;
    mockMail.length = 0;
    mockIntentRetrieve.mockResolvedValue({ id: 'pi_refund', status: 'succeeded', currency: 'usd', amount: 10800, amount_received: 10800, latest_charge: 'ch_1' });
    await User.updateOne({ _id: booking.user }, { $set: { emailVerified: true } });
    const token = await signToken({ sub: String(booking.user), scope: 'customer' });
    const cancel = (bearer = token) => cancelBooking(new NextRequest(`https://example.test/api/bookings/${booking._id}/cancel`, {
      method: 'POST', body: JSON.stringify({ reason: 'Plans changed' }),
      headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json', 'idempotency-key': 'cancel-test-0001' },
    }), { params: Promise.resolve({ id: String(booking._id) }) });

    const stranger = await User.create({ firstName: 'Other', lastName: 'Guest', email: 'other@example.test', role: 'customer' });
    expect((await cancel(await signToken({ sub: String(stranger._id), scope: 'customer' }))).status).toBeGreaterThanOrEqual(400);
    expect(mockRefundCreate).not.toHaveBeenCalled();

    const statuses = (await Promise.all([cancel(), cancel()])).map((response) => response.status);
    expect(statuses).toEqual([200, 200]);
    expect((await cancel()).status).toBe(200);
    const cancelled = await Booking.findById(booking._id).lean();
    expect(cancelled).toMatchObject({ status: 'Cancelled', refundState: 'succeeded', refundAmount: 108 });
    // Both requests may reach the provider; the shared key makes that one refund.
    expect(new Set(mockRefundCreate.mock.calls.map(([, options]) => options.idempotencyKey)).size).toBe(1);
    expect(cancelled!.editHistory!.filter((entry) => entry.changeType === 'refund')).toHaveLength(1);
    expect(cancelled!.refundNotificationState).toBe('sent');
    expect(cancelled!.refundNotificationAttempts).toBe(1);
  });
});

it('a second tap that arrives after the first has finished is told the booking is cancelled', async () => {
  const tourId = await tour();
  await deliver(paidEvent(tourId, 'pi_twice', await heldPayment(tourId, 'pi_twice')));
  const booking = (await Booking.findOne({ paymentId: 'pi_twice' }).lean())!;
  mockIntentRetrieve.mockResolvedValue({ id: 'pi_twice', status: 'succeeded', currency: 'usd', amount: 10800, amount_received: 10800, latest_charge: 'ch_1' });
  await User.updateOne({ _id: booking.user }, { $set: { emailVerified: true } });
  const token = await signToken({ sub: String(booking.user), scope: 'customer' });
  const cancel = () => cancelBooking(new NextRequest(`https://example.test/api/bookings/${booking._id}/cancel`, {
    method: 'POST', body: '{}', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  }), { params: Promise.resolve({ id: String(booking._id) }) });
  // The slower request has read the booking; before it can claim the refund, the other one finishes.
  const claim = Booking.findOneAndUpdate.bind(Booking) as (...args: unknown[]) => unknown;
  let first: Response | undefined;
  const spy = jest.spyOn(Booking, 'findOneAndUpdate').mockImplementationOnce(((...args: unknown[]) => ({
    lean: async () => { first = await cancel(); return (claim(...args) as { lean: () => Promise<unknown> }).lean(); },
  })) as never);
  const second = await cancel();
  spy.mockRestore();
  expect([first!.status, second.status]).toEqual([200, 200]);
  expect(await second.json()).toMatchObject({ success: true, replayed: true, bookingStatus: 'Cancelled' });
  expect(mockRefundCreate).toHaveBeenCalledTimes(1);
});

describe('sign-in and admin saves', () => {
  const post = (url: string, body: unknown) => new NextRequest(url, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' } });

  it('signs a customer in, counts a wrong password and clears the count on success', async () => {
    const user = await User.create({ firstName: 'Test', lastName: 'Guest', email: 'signin@example.test', role: 'customer', password: await bcrypt.hash('correct horse', 4) });
    const attempt = (password: string) => customerLogin(post('https://example.test/api/auth/login', { email: 'signin@example.test', password }));
    expect((await attempt('wrong')).status).toBe(401);
    expect(await User.findById(user._id).select('+adminLoginAttempts').lean()).toMatchObject({ adminLoginAttempts: 1 });
    const response = await attempt('correct horse');
    expect(response.status).toBe(200);
    expect(response.cookies.get('authToken')?.value).toBeTruthy();
    expect(await User.findById(user._id).select('+adminLoginAttempts').lean()).toMatchObject({ adminLoginAttempts: 0, role: 'customer' });
  });

  it('signs an administrator in and saves a tour without touching its other fields', async () => {
    const admin = await User.create({ firstName: 'Test', lastName: 'Editor', email: 'editor@example.test', role: 'admin', twoFactorEnabled: false, password: await bcrypt.hash('correct horse', 4) });
    const signedIn = await adminLogin(post('https://example.test/api/admin/login', { email: 'editor@example.test', password: 'correct horse' }));
    expect(signedIn.status).toBe(200);
    await expect(signedIn.json()).resolves.toMatchObject({ success: true, requiresTwoFactorSetup: true });

    await User.updateOne({ _id: admin._id }, { $set: { twoFactorEnabled: true } });
    const tourId = await tour();
    const token = await signAdminSessionToken({ userId: String(admin._id), email: admin.email, firstName: 'Test', lastName: 'Editor', role: 'admin', permissions: [] });
    const save = (body: unknown, bearer = token) => saveTour(new NextRequest(`https://example.test/api/admin/tours/${tourId}`, {
      method: 'PUT', body: JSON.stringify(body), headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
    }), { params: Promise.resolve({ id: tourId }) });
    expect((await save({ meetingPoint: 'Harbour gate' })).status).toBe(200);
    expect((await save({ bookingCutoffMinutes: 60 })).status).toBe(200);
    expect(await Tour.findById(tourId).lean()).toMatchObject({
      meetingPoint: 'Harbour gate', bookingCutoffMinutes: 60, title: 'Database journey tour', discountPrice: 50, tenantId: 'default', isPublished: true,
    });
    const customer = await signToken({ sub: String(admin._id), scope: 'customer' });
    expect((await save({ meetingPoint: 'Elsewhere' }, customer)).status).toBe(401);
  });
});
