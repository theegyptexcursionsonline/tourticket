/** @jest-environment node */
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { MongoMemoryServer } from 'mongodb-memory-server';

// A colleague confirms the address of a guest who cannot open the mailbox. Real routes, guards and database.
const mockMail = jest.fn();
jest.mock('@/lib/jwt', () => jest.requireActual('../../test-support/signedTokens.cjs'));
jest.mock('mailgun.js', () => ({ __esModule: true, default: function Mailgun() { return { client: () => ({ messages: { create: mockMail } }) }; } }));
jest.mock('@/lib/email/emailService', () => ({ EmailService: new Proxy({}, { get: () => mockMail }) }));

import dbConnect from '@/lib/dbConnect';
import Booking from '@/lib/models/Booking';
import User from '@/lib/models/user';
import AdminMutationAudit from '@/lib/models/AdminMutationAudit';
import { ADDRESS_CODE_MINUTES, addressCode, isAddressCode } from '@/lib/auth/addressCode';
import { signAdminSessionToken } from '@/lib/auth/adminSession';
import { signToken } from '@/lib/jwt';
import { GET as preview, POST as confirm } from '@/app/api/admin/users/[id]/confirm-address/route';
import { GET as listUsers } from '@/app/api/admin/users/route';
import { GET as codeRoute } from '@/app/api/user/address-code/route';
import { GET as myBookings } from '@/app/api/bookings/route';
import { GET as me } from '@/app/api/auth/me/route';

jest.setTimeout(60_000);
const env = { ...process.env };
let server: MongoMemoryServer;
let count = 0;
type Person = { _id: unknown; email: string; role: string };
const person = async (role: string, extra: object = {}) => await User.create({ firstName: 'Test', lastName: role, email: `confirm-${count += 1}@example.test`, role, password: 'not-used-here', ...(role === 'customer' ? {} : { twoFactorEnabled: true }), ...extra } as never) as unknown as Person;
const staff = (user: Person) => signAdminSessionToken({ userId: String(user._id), email: user.email, role: user.role, permissions: [] } as never);
const guest = (user: Person) => signToken({ sub: String(user._id), email: user.email, scope: 'customer', role: 'customer' }, { expiresIn: '1h' });
const ask = (path: string, token?: string, body?: unknown) => new NextRequest(`http://localhost${path}`, {
  method: body === undefined ? 'GET' : 'POST',
  headers: { host: 'localhost', origin: 'http://localhost', 'content-type': 'application/json', ...(token ? { cookie: `authToken=${token}` } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const REASON = 'Mailbox closed with the old employer';
const good = (user: Person, extra: object = {}) => ({ check: 'booking_details', reason: REASON, guestCode: addressCode(String(user._id)).code, expectedToAppear: 2, ...extra });
const press = async (token: string | undefined, user: Person | { _id: string }, body: object) => {
  const response = await confirm(ask(`/api/admin/users/${user._id}/confirm-address`, token, body), { params: Promise.resolve({ id: String(user._id) }) });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
};
const look = async (token: string | undefined, user: Person) => {
  const response = await preview(ask(`/api/admin/users/${user._id}/confirm-address`, token), { params: Promise.resolve({ id: String(user._id) }) });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
};
const stored = (user: Person) => User.findById(user._id).select('+addressConfirmedByStaff +password').lean<Record<string, never> & { emailVerified: boolean; addressConfirmedByStaff?: Record<string, unknown> }>();
const log = () => AdminMutationAudit.find().sort({ _id: 1 }).lean();
/** One own booking and two earlier ones, one of them of a tour site. */
const withBookings = async (extra: object = {}) => {
  const user = await person('customer', extra);
  const row = { user: user._id, tour: new mongoose.Types.ObjectId(), date: new Date('2027-05-01'), time: '10:00', guests: 1, totalPrice: 10, status: 'Confirmed' };
  await Booking.collection.insertMany([
    { ...row, bookingReference: 'QA-OWN', paymentId: 'a', bookedAs: 'signed_in' }, { ...row, bookingReference: 'QA-OLDER', paymentId: 'b' },
    { ...row, bookingReference: 'QA-TOUR-SITE', paymentId: 'c', tenantId: 'makadi-bay' },
  ] as never);
  return user;
};

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  Object.assign(process.env, { MONGODB_URI: server.getUri('eeo-confirm-address'), JWT_SECRET: 'confirm-address-test-secret-0123456789abcdef', ABUSE_LIMIT_HASH_SECRET: 'confirm-address-limit-not-real-0123456789' });
  await dbConnect();
  for (const method of ['log', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
}, 120_000);
beforeEach(async () => {
  for (const collection of await mongoose.connection.db!.collections()) await collection.deleteMany({});
  mockMail.mockClear();
});
afterEach(() => expect(mockMail).not.toHaveBeenCalled());
afterAll(async () => {
  jest.restoreAllMocks();
  await mongoose.disconnect();
  await server?.stop();
  process.env = env;
}, 60_000);

describe('who may do it', () => {
  it.each(['operations', 'content', 'support'])('%s is refused, and it is recorded', async (role) => {
    const user = await withBookings();
    const token = await staff(await person(role));
    expect((await look(token, user)).status).toBe(403);
    expect((await press(token, user, good(user))).status).toBe(403);
    expect((await stored(user))!.emailVerified).toBe(false);
    expect(await log()).toMatchObject([{ outcome: 'rejected', statusCode: 403, actorRole: role, summary: 'Tried to confirm a guest address' }]);
  });

  it('a guest, the account itself and a visitor are refused', async () => {
    const user = await withBookings();
    for (const token of [undefined, await guest(user), await guest(await person('customer'))]) {
      expect((await look(token, user)).status).toBe(401);
      expect((await press(token, user, good(user))).status).toBe(401);
    }
    expect((await stored(user))!.emailVerified).toBe(false);
  });

  it.each([['admin', {}], ['super_admin', {}], ['support', { permissions: ['manageUsers'] }]])('%s with "manage users" may', async (role, extra) => {
    const user = await withBookings();
    expect(await press(await staff(await person(role, extra)), user, good(user))).toMatchObject({ status: 200, body: { appeared: 2 } });
  });
});

describe('which accounts', () => {
  it.each(['admin', 'super_admin', 'operations', 'content', 'support'])('never a colleague: %s', async (role) => {
    const token = await staff(await person('super_admin'));
    const colleague = await person(role, { emailVerified: false });
    expect(await look(token, colleague)).toMatchObject({ status: 403, body: { code: 'NOT_A_CUSTOMER' } });
    expect(await press(token, colleague, good(colleague))).toMatchObject({ status: 403, body: { code: 'NOT_A_CUSTOMER' } });
    expect((await stored(colleague))!.emailVerified).toBe(false);
  });

  it('never oneself', async () => {
    const me = await person('super_admin');
    expect(await press(await staff(me), me, good(me))).toMatchObject({ status: 403, body: { code: 'OWN_ACCOUNT' } });
  });

  it.each([
    ['switched off', { isActive: false }, 'SWITCHED_OFF', 409],
    ['a guest profile nobody can sign in to', { password: undefined, isGuestProfile: true }, 'NO_SIGN_IN', 409],
  ])('not one that is %s', async (_name, extra, code, status) => {
    const token = await staff(await person('admin'));
    const user = await withBookings(extra);
    expect(await press(token, user, good(user))).toMatchObject({ status, body: { code } });
    expect((await stored(user))!.emailVerified).toBe(false);
  });

  it('answers plainly for an unknown or invalid account', async () => {
    const token = await staff(await person('admin'));
    expect((await press(token, { _id: '507f1f77bcf86cd799439011' }, {})).status).toBe(404);
    expect((await press(token, { _id: 'x' }, {})).status).toBe(400);
  });
});

describe('what it takes', () => {
  it.each([
    ['no reason', { reason: '' }, 400, 'REASON_REQUIRED'],
    ['a reason of spaces', { reason: '              ' }, 400, 'REASON_REQUIRED'],
    ['a very long reason', { reason: 'x'.repeat(301) }, 400, 'REASON_REQUIRED'],
    ['no check of the person', { check: undefined }, 400, 'CHECK_REQUIRED'],
    ['an unknown check', { check: 'toString' }, 400, 'CHECK_REQUIRED'],
    ['no code', { guestCode: undefined }, 422, 'WRONG_CODE'],
    ['a list for a code', { guestCode: { $ne: '' } }, 422, 'WRONG_CODE'],
    ['another number of bookings than shown', { expectedToAppear: 1 }, 409, 'COUNT_CHANGED'],
    ['no number of bookings', { expectedToAppear: undefined }, 409, 'COUNT_CHANGED'],
  ])('refuses %s', async (_name, extra, status, code) => {
    const user = await withBookings();
    expect(await press(await staff(await person('admin')), user, good(user, extra))).toMatchObject({ status, body: { code } });
    expect((await stored(user))!).toMatchObject({ emailVerified: false });
    expect((await stored(user))!.addressConfirmedByStaff).toBeUndefined();
  });

  it('the code of another account does not open this one', async () => {
    const [user, other] = [await withBookings(), await person('customer')];
    expect(await press(await staff(await person('admin')), user, good(user, { guestCode: addressCode(String(other._id)).code }))).toMatchObject({ status: 422 });
  });

  it('stops after five codes in an hour, also for the right one', async () => {
    const user = await withBookings();
    const token = await staff(await person('admin'));
    const { code } = addressCode(String(user._id));
    const wrong = code === '000000' ? '000001' : '000000';
    for (let turn = 0; turn < 5; turn += 1) expect((await press(token, user, good(user, { guestCode: wrong }))).status).toBe(422);
    expect(await press(token, user, good(user))).toMatchObject({ status: 429, body: { code: 'TOO_MANY_TRIES' } });
    expect((await stored(user))!.emailVerified).toBe(false);
  });

  it('a code counts in its own ten minutes and the next', () => {
    const start = 1_800_000_000_000;
    const { code, validUntil } = addressCode('a', start);
    const step = ADDRESS_CODE_MINUTES * 60_000;
    expect(validUntil.getTime()).toBeGreaterThan(start);
    expect(isAddressCode('a', `${code.slice(0, 3)} ${code.slice(3)}`, start)).toBe(true);
    expect(isAddressCode('a', code, start + step)).toBe(true);
    expect(isAddressCode('a', code, start + 2 * step)).toBe(false);
    expect(isAddressCode('a', code, start - step)).toBe(false);
  });
});

describe('what happens', () => {
  it('the guest reads the code in the account; after it the earlier bookings are there and no booking has changed', async () => {
    const user = await withBookings();
    const token = await guest(user);
    const refs = async () => ((await (await myBookings(ask('/api/bookings', token))).json()).data as { bookingReference: string }[]).map((row) => row.bookingReference).sort();
    const before = JSON.stringify(await Booking.collection.find().toArray());
    const shown = await (await codeRoute(ask('/api/user/address-code', token))).json();
    const admin = await person('admin');
    expect(await refs()).toEqual(['QA-OWN']);
    expect((await look(await staff(admin), user)).body).toMatchObject({ shownNow: 1, willAppear: 2 });

    expect(await press(await staff(admin), user, good(user, { guestCode: shown.addressCode, reason: `  ${REASON}\n ` }))).toMatchObject({ status: 200, body: { appeared: 2 } });
    // The main site lists its own brand; the tour sites show theirs.
    expect(await refs()).toEqual(['QA-OLDER', 'QA-OWN']);
    expect(JSON.stringify(await Booking.collection.find().toArray())).toBe(before);
    expect(await stored(user)).toMatchObject({ emailVerified: true, role: 'customer', password: 'not-used-here', addressConfirmedByStaff: { by: String(admin._id), check: 'booking_details', reason: REASON } });

    const [entry, ...more] = await log();
    expect(more).toEqual([]);
    expect(entry).toMatchObject({ actorUserId: String(admin._id), action: 'execute', outcome: 'succeeded', resourceType: 'users', resourceId: String(user._id), summary: 'Confirmed a guest address; 2 earlier bookings now shown' });
    expect(Object.fromEntries(entry.changes!.map(({ field, after }) => [field, after]))).toEqual({
      emailVerified: true, checkedBy: 'They gave the reference, trip and date of a booking', reason: REASON, bookingsNowShown: 2,
    });
    expect(JSON.stringify(await log())).not.toContain(shown.addressCode);
    expect((await codeRoute(ask('/api/user/address-code', token))).status).toBe(409);
  });

  it('two colleagues and a double press confirm it once; the first record stays', async () => {
    const user = await withBookings();
    const people = [await person('admin'), await person('super_admin')];
    const tokens = await Promise.all(people.map(staff));
    const answers = await Promise.all([0, 1, 0, 1].map((who) => press(tokens[who], user, good(user, { reason: `${REASON}, colleague ${who}` }))));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200]);
    expect(answers.filter(({ body }) => !body.replayed)).toHaveLength(1);
    const record = (await stored(user))!.addressConfirmedByStaff!;
    expect(await press(tokens[0], user, good(user, { reason: 'A later reason, not kept' }))).toMatchObject({ status: 200, body: { replayed: true } });
    expect((await stored(user))!.addressConfirmedByStaff).toEqual(record);
    expect((await log()).filter(({ summary }) => summary.startsWith('Confirmed'))).toHaveLength(1);
  });

  it('is refused for an account switched off between the check and the confirmation', async () => {
    const user = await withBookings();
    const token = await staff(await person('admin'));
    const update = jest.spyOn(User, 'updateOne').mockImplementationOnce((async (...args: Parameters<typeof User.updateOne>) => {
      await User.collection.updateOne({ _id: user._id as never }, { $set: { isActive: false } });
      return User.updateOne(...args);
    }) as never);
    expect(await press(token, user, good(user))).toMatchObject({ status: 409, body: { code: 'ACCOUNT_CHANGED' } });
    expect((await stored(user))!.emailVerified).toBe(false);
    update.mockRestore();
  });

  it('the record is never sent to the guest or in the staff list; the list says who still waits', async () => {
    const user = await withBookings({ emailVerified: true, addressConfirmedByStaff: { by: 'x', name: 'STAFF-SECRET', at: new Date(), check: 'document', reason: 'STAFF-SECRET' } });
    const waiting = await person('customer');
    expect(await (await me(ask('/api/auth/me', await guest(user)))).text()).not.toContain('STAFF-SECRET');
    const list = await (await listUsers(ask('/api/admin/users', await staff(await person('admin'))))).text();
    expect(list).not.toMatch(/STAFF-SECRET|not-used-here/);
    expect((JSON.parse(list) as { _id: string }[]).find(({ _id }) => _id === String(waiting._id))).toMatchObject({ role: 'customer', emailVerified: false });
  });

  it('shows the code to the signed-in guest only', async () => {
    expect((await codeRoute(ask('/api/user/address-code'))).status).toBe(401);
    expect((await codeRoute(ask('/api/user/address-code', await staff(await person('admin'))))).status).toBe(401);
  });
});
