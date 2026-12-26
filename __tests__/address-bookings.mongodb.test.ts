/** @jest-environment node */
import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { MongoMemoryServer } from 'mongodb-memory-server';

// Somebody signs up with an address that is not theirs. Its owner then books by card, or by phone
// with the staff. Real routes, real database, real signatures on the payment events; only mail and
// the payment provider's network calls are replaced (the harness of paid-booking-journeys).

const mockMail: string[] = [];
const mockMailData: Record<string, unknown>[] = [];
const mockRefundCreate = jest.fn();
const mockIntentRetrieve = jest.fn();
let mockSignature = '';

jest.mock('next/headers', () => ({
  headers: async () => ({ get: (name: string) => (name === 'stripe-signature' ? mockSignature : null) }),
}));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn(), unstable_cache: (work: unknown) => work }));
jest.mock('@/lib/email/emailService', () => ({
  EmailService: new Proxy({}, { get: (_target, name) => async (data: unknown) => { mockMail.push(String(name)); mockMailData.push(data as Record<string, unknown>); } }),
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
import CheckoutPaymentQuote from '@/lib/models/CheckoutPaymentQuote';
import Tour from '@/lib/models/Tour';
import User from '@/lib/models/user';
import CheckoutInventoryHold from '@/lib/models/CheckoutInventoryHold';
import CheckoutInventoryLease from '@/lib/models/CheckoutInventoryLease';
import { bindInventoryHoldsToPayment, createInventoryHolds } from '@/lib/checkout/inventoryHolds';
import { signToken } from '@/lib/jwt';
import { signAdminSessionToken } from '@/lib/auth/adminSession';
import { bookingGuestName, bookingsVisibleTo } from '@/lib/bookings/addressOwner';
import { POST as stripeWebhook } from '@/app/api/webhooks/stripe/route';
import { GET as myBookings } from '@/app/api/user/bookings/route';
import { GET as bookingList } from '@/app/api/bookings/route';
import { GET as oneBooking } from '@/app/api/bookings/[id]/route';
import { POST as cancelBooking } from '@/app/api/bookings/[id]/cancel/route';
import { GET as mayReview } from '@/app/api/tours/[tourId]/reviews/check/route';
import { GET as byReference } from '@/app/api/booking/verify/[reference]/route';
import { GET as guideList } from '@/app/api/admin/manifests/route';
import { GET as staffList, POST as staffBooking } from '@/app/api/admin/bookings/route';
import { GET as dashboard } from '@/app/api/admin/dashboard/route';

const WEBHOOK_SECRET = 'whsec_local_database_test';
const DATE = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
const TIME = '10:00';
const env = { ...process.env };
let server: MongoMemoryServer;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  Object.assign(process.env, {
    MONGODB_URI: server.getUri('owners'),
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
  mockMailData.length = 0;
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

const OWNER = 'guest@example.test';
const stranger = async (extra: object = {}) => User.create({ firstName: 'Mallory', lastName: 'Stranger', email: OWNER, role: 'customer', password: await bcrypt.hash('x', 4), ...extra });
const get = (path: string, token?: string) => new NextRequest(`https://example.test${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
const pay = async (id: string) => { const tourId = await tour(); expect((await deliver(paidEvent(tourId, id, await heldPayment(tourId, id)))).status).toBe(200); return (await Booking.findOne({ paymentId: id }).lean())!; };

/** Everything an account can reach of one booking. */
async function seenBy(user: { _id: unknown }, booking: { _id: unknown; bookingReference: string; tour: unknown }) {
  const token = await signToken({ sub: String(user._id), scope: 'customer' });
  const id = String(booking._id);
  const text = async (response: Response) => JSON.stringify(await response.json());
  const cancel = await cancelBooking(new NextRequest(`https://example.test/api/bookings/${id}/cancel`, {
    method: 'POST', body: '{}', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': `cancel-${new mongoose.Types.ObjectId()}` },
  }), { params: Promise.resolve({ id }) });
  return {
    mine: (await text(await myBookings(get('/api/user/bookings', token)))).includes(booking.bookingReference),
    list: (await text(await bookingList(get('/api/bookings', token)))).includes(booking.bookingReference),
    one: (await oneBooking(get(`/api/bookings/${id}`, token), { params: Promise.resolve({ id }) })).status,
    cancel: cancel.status === 200,
  };
}
const NOTHING = { mine: false, list: false, one: 404, cancel: false };
const refundable = () => mockIntentRetrieve.mockImplementation(async (id: string) => ({ id, status: 'succeeded', currency: 'usd', amount: 10800, amount_received: 10800, latest_charge: 'ch_1' }));

describe('a card payment confirmed late, for an address somebody else had signed up with', () => {
  it('is confirmed and mailed as always, and the unproven account sees and can do nothing', async () => {
    refundable();
    const account = await stranger();
    const booking = await pay('pi_unproven');
    expect(booking).toMatchObject({ status: 'Confirmed', user: account._id, awaitingAddressProof: true, bookedForName: 'Test Guest', bookedAs: 'guest', finishedByPaymentEvent: true });
    expect(mockMail.filter((name) => name === 'sendBookingConfirmation')).toHaveLength(1);
    expect(mockMailData[0]).toMatchObject({ customerEmail: OWNER, customerName: 'Test Guest', bookingId: booking.bookingReference });
    expect(await seenBy(account, booking)).toEqual(NOTHING);
    expect(mockRefundCreate).not.toHaveBeenCalled();
    // The same event again changes nothing and does not lose the mark.
    expect((await deliver(paidEvent(String(booking.tour), 'pi_unproven', keyFor('pi_unproven')))).status).toBe(200);
    expect(await Booking.find({ paymentId: 'pi_unproven' }).lean()).toMatchObject([{ awaitingAddressProof: true, status: 'Confirmed' }]);
  });

  it('is always reachable with the reference from the mail, without signing in', async () => {
    await stranger();
    const booking = await pay('pi_reference');
    const response = await byReference(get(`/api/booking/verify/${booking.bookingReference}`), { params: Promise.resolve({ reference: booking.bookingReference }) });
    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).toContain(booking.bookingReference);
  });

  it('appears in the account, and can be cancelled there, as soon as the address is proven', async () => {
    refundable();
    const account = await stranger();
    const booking = await pay('pi_proven_later');
    await User.updateOne({ _id: account._id }, { $set: { emailVerified: true } });
    expect(await seenBy(account, booking)).toEqual({ mine: true, list: true, one: 200, cancel: true });
  });

  it.each([
    ['a confirmed account', () => stranger({ emailVerified: true })],
    ['a profile from an earlier guest booking', () => User.create({ firstName: 'Test', lastName: 'Guest', email: OWNER, role: 'customer', isGuestProfile: true })],
    ['no account yet', async () => null],
  ])('joins at once: %s', async (_name, make) => {
    const account = await make();
    const booking = await pay('pi_joins');
    expect(booking).not.toHaveProperty('awaitingAddressProof');
    expect(booking).not.toHaveProperty('bookedForName');
    if (account) expect(String(booking.user)).toBe(String(account._id));
    expect(await User.countDocuments({ email: OWNER })).toBe(1);
  });

  it('is seen by an unproven account that was signed in when it was paid, and by no other', async () => {
    const account = await stranger();
    const quoteFor = (paymentIntentId: string, signedInAccountId: unknown) => CheckoutPaymentQuote.create({
      paymentIntentId, quoteBinding: keyFor(paymentIntentId), tenantId: 'default', signedInAccountId: String(signedInAccountId),
      customer: { email: OWNER, firstName: 'Test', lastName: 'Guest' }, cart: [{}], cartSummary: [], expiresAt: new Date(Date.now() + 86_400_000),
      pricing: { subtotal: 100, serviceFee: 3, tax: 5, discount: 0, total: 108, currency: 'USD' },
    });
    const tourId = await tour();
    const cart = (paidEvent(tourId, 'x', 'x').data.object.metadata as { cart_data: string }).cart_data;
    for (const [id, who, waits] of [['pi_signed_in', account._id, false], ['pi_other', new mongoose.Types.ObjectId(), true]] as const) {
      await quoteFor(id, who);
      await CheckoutPaymentQuote.updateOne({ paymentIntentId: id }, { $set: { cartSummary: JSON.parse(cart) } });
      expect((await deliver(paidEvent(tourId, id, await heldPayment(tourId, id)))).status).toBe(200);
      const booking = (await Booking.findOne({ paymentId: id }).lean())!;
      expect([id, Boolean(booking.awaitingAddressProof), booking.bookedAs]).toEqual([id, waits, waits ? 'guest' : 'signed_in']);
    }
  });
});

const staffToken = async () => {
  const user = await User.create({ firstName: 'Desk', lastName: 'Staff', email: 'desk@example.test', role: 'admin', twoFactorEnabled: true, password: 'not-used-here' });
  return signAdminSessionToken({ userId: String(user._id), email: user.email, firstName: 'Desk', lastName: 'Staff', role: 'admin', permissions: [] });
};

describe('a booking staff enter for a caller', () => {
  const enter = async (token: string) => {
    const tourId = await tour();
    const response = await staffBooking(new NextRequest('https://example.test/api/admin/bookings', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        tourId, customer: { name: 'Test Guest', firstName: 'Test', lastName: 'Guest', email: OWNER, phone: '+201000000009' },
        booking: { date: DATE, time: TIME, adultGuests: 2 }, pricing: { quoteVersion: 0 }, payment: { status: 'pending', method: 'cash' },
      }),
    }));
    expect([response.status, response.status < 300 ? '' : await response.json()]).toEqual([response.status, '']);
    return (await Booking.findOne({ tour: tourId }).lean())!;
  };

  it('waits for proof of the address; the guide reads the name of the guest, not of the stranger', async () => {
    refundable();
    const account = await stranger({ phone: '+999' });
    const token = await staffToken();
    const booking = await enter(token);
    expect(booking).toMatchObject({ source: 'manual', bookedAs: 'staff', user: account._id, awaitingAddressProof: true, bookedForName: 'Test Guest' });
    expect(await seenBy(account, booking)).toEqual(NOTHING);

    // The route stores midnight of the server's own zone, which is UTC in production and not on every desk.
    await Booking.updateOne({ _id: booking._id }, { $set: { date: new Date(`${DATE}T00:00:00Z`) } });
    const list = await (await guideList(get(`/api/admin/manifests?tourId=${booking.tour}&date=${DATE}`, token))).json();
    expect(list.bookings).toMatchObject([{ reference: booking.bookingReference, name: 'Test Guest', email: OWNER, phone: '+201000000009' }]);

    await User.updateOne({ _id: account._id }, { $set: { emailVerified: true } });
    expect(await seenBy(account, booking)).toMatchObject({ mine: true, list: true, one: 200 });
  });

  it('is listed for the staff, found and announced under the name of the guest', async () => {
    await stranger();
    const token = await staffToken();
    const booking = await enter(token);
    const rows = async (search: string) => (await (await staffList(get(`/api/admin/bookings?search=${encodeURIComponent(search)}`, token))).json()).data as { bookingReference: string; user: { name: string; email: string } }[];
    for (const search of ['', 'Test Guest', OWNER]) expect(await rows(search)).toMatchObject([{ bookingReference: booking.bookingReference, user: { name: 'Test Guest', email: OWNER } }]);
    const shown = JSON.stringify(await (await dashboard(get('/api/admin/dashboard', token))).json());
    expect(shown).toContain('by Test Guest');
    expect(shown).not.toContain('Mallory');
  });

  it('joins a confirmed account at once', async () => {
    const account = await stranger({ emailVerified: true });
    const booking = await enter(await staffToken());
    expect(booking).not.toHaveProperty('awaitingAddressProof');
    expect(await seenBy(account, booking)).toMatchObject({ mine: true, one: 200 });
  });
});

describe('what the account is told', () => {
  const told = async (user: { _id: unknown }) => {
    const token = await signToken({ sub: String(user._id), scope: 'customer' });
    const body = await (await bookingList(get('/api/bookings', token))).json();
    return { ...body, pagination: body.pagination.totalCount };
  };

  it('is word for word the same with and without a waiting booking', async () => {
    const account = await stranger();
    const without = await told(account);
    await pay('pi_told');
    expect(await told(account)).toEqual(without);
    expect(without).toEqual({ success: true, data: [], addressConfirmed: false, pagination: 0 });
  });

  it('a confirmed account is not asked', async () => {
    expect((await told(await stranger({ emailVerified: true }))).addressConfirmed).toBe(true);
  });
});

describe('bookings from before', () => {
  const before = async (account: Awaited<ReturnType<typeof stranger>>, extra: object = {}) => {
    const tourId = await tour();
    return (await Booking.create({
      bookingReference: 'QA-BEFORE-0001', tour: tourId, user: account._id, date: new Date(`${DATE}T00:00:00Z`), dateString: DATE, time: TIME,
      guests: 2, adultGuests: 2, totalPrice: 108, amountPaid: 108, status: 'Confirmed', paymentStatus: 'paid', paymentId: 'pi_before', paymentItemIndex: 0, ...extra,
    })).toObject();
  };
  const stored = async () => JSON.stringify(await Booking.collection.find().toArray());

  it('wait for an account that never confirmed its address: nothing is shown, cancelled or changed', async () => {
    refundable();
    const account = await stranger();
    const booking = await before(account);
    const asStored = await stored();
    expect(asStored).not.toMatch(/bookedAs|awaitingAddressProof/);
    expect(await seenBy(account, booking)).toEqual(NOTHING);
    expect(await stored()).toBe(asStored);
    expect([mockRefundCreate.mock.calls, mockMail]).toEqual([[], []]);
  });

  it('come back, and can be cancelled again, once the address is confirmed', async () => {
    refundable();
    const account = await stranger();
    const booking = await before(account);
    await User.updateOne({ _id: account._id }, { $set: { emailVerified: true } });
    expect(await seenBy(account, booking)).toEqual({ mine: true, list: true, one: 200, cancel: true });
  });

  it('wait also when the record says that a guest or the staff made them', async () => {
    const account = await stranger();
    for (const bookedAs of ['guest', 'staff']) {
      const booking = await before(account, { bookedAs });
      expect(await seenBy(account, booking)).toEqual(NOTHING);
      await Booking.deleteMany({});
    }
  });

  it('do not hide what the account booked itself while signed in', async () => {
    refundable();
    const account = await stranger();
    const booking = await before(account, { bookedAs: 'signed_in' });
    expect(await seenBy(account, booking)).toEqual({ mine: true, list: true, one: 200, cancel: true });
  });

  it('stay with the account for the staff, and open by reference for the guest', async () => {
    const account = await stranger();
    const booking = await before(account);
    const token = await staffToken();
    const listed = await (await staffList(get(`/api/admin/bookings?search=${booking.bookingReference}`, token))).json();
    expect(listed.data).toMatchObject([{ bookingReference: booking.bookingReference, user: { email: OWNER } }]);
    const guides = await (await guideList(get(`/api/admin/manifests?tourId=${booking.tour}&date=${DATE}`, token))).json();
    expect(guides.bookings).toMatchObject([{ reference: booking.bookingReference, email: OWNER }]);
    const open = await byReference(get(`/api/booking/verify/${booking.bookingReference}`), { params: Promise.resolve({ reference: booking.bookingReference }) });
    expect(open.status).toBe(200);
  });

  it('are never spoken of to the unconfirmed account, which only gets the general line', async () => {
    const account = await stranger();
    await before(account);
    const token = await signToken({ sub: String(account._id), scope: 'customer' });
    expect(await (await bookingList(get('/api/bookings', token))).json()).toMatchObject({ data: [], addressConfirmed: false, pagination: { totalCount: 0 } });
  });

  it.each([
    // The same table is tested by the website, the app's service and the tour sites.
    ['from before it was recorded', {}, [false, true, true]],
    ['made by a guest', { bookedAs: 'guest' }, [false, true, true]],
    ['entered by staff', { bookedAs: 'staff' }, [false, true, true]],
    ['made while signed in', { bookedAs: 'signed_in' }, [true, true, true]],
    ['made by a guest, waiting', { bookedAs: 'guest', awaitingAddressProof: true }, [false, false, true]],
    ['made while signed in, waiting', { bookedAs: 'signed_in', awaitingAddressProof: true }, [false, false, true]],
    ['of another account', { bookedAs: 'signed_in', user: new mongoose.Types.ObjectId() }, [false, false, false]],
  ])('%s: unconfirmed, unconfirmed with the undo switch, confirmed', async (_name, extra, expected) => {
    const account = { _id: new mongoose.Types.ObjectId() };
    const seen = async (emailVerified: boolean) => (await Booking.countDocuments(bookingsVisibleTo({ _id: account._id, emailVerified }))) === 1;
    await Booking.collection.deleteMany({});
    await Booking.collection.insertOne({ user: account._id, bookingReference: 'QA-TABLE', ...extra } as never);
    const answers = [await seen(false)];
    for (const [value, address] of [['true', false], ['yes', false], ['true', true]] as const) {
      process.env.SHOW_UNRECORDED_BOOKINGS = value;
      answers.push(await seen(address));
    }
    delete process.env.SHOW_UNRECORDED_BOOKINGS;
    // Only the exact word "true" switches the rule off.
    expect(answers).toEqual([expected[0], expected[1], expected[0], expected[2]]);
  });

  it('a waiting or older booking gives no right to review the trip; an own one does', async () => {
    const account = await stranger();
    const token = await signToken({ sub: String(account._id), scope: 'customer' });
    const tourId = await tour();
    const past = { tenantId: 'default', tour: new mongoose.Types.ObjectId(tourId), user: account._id, status: 'Confirmed', date: new Date(Date.now() - 86_400_000) };
    const may = async () => (await (await mayReview(get(`/api/tours/${tourId}/reviews/check`, token), { params: Promise.resolve({ tourId }) })).json()).canReview;
    await Booking.collection.insertOne({ ...past, bookingReference: 'QA-WAITS', awaitingAddressProof: true } as never);
    await Booking.collection.insertOne({ ...past, bookingReference: 'QA-OLD' } as never);
    expect(await may()).toBe(false);
    await Booking.collection.insertOne({ ...past, bookingReference: 'QA-OWN', bookedAs: 'signed_in' } as never);
    expect(await may()).toBe(true);
  });

  it('uses the account name when the booking has none of its own', () => {
    expect(bookingGuestName({}, { firstName: 'Ann', lastName: 'Lee' })).toBe('Ann Lee');
    expect(bookingGuestName({ bookedForName: 'Test Guest' }, { firstName: 'Mallory' })).toBe('Test Guest');
    expect(bookingGuestName({}, null)).toBe('');
  });
});
