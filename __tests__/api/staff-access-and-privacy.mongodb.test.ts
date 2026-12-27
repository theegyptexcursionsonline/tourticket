/** @jest-environment node */
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { NextRequest } from 'next/server';
import { MongoMemoryServer } from 'mongodb-memory-server';

// Who may change whose access, which sessions end, what a visitor sees of a
// review, and whose banner and offers this site may touch. Real guards, real
// database engine; mail is replaced and must stay silent on every refusal.
jest.mock('@/lib/jwt', () => jest.requireActual('../../test-support/signedTokens.cjs'));
jest.mock('@/lib/algolia', () => new Proxy({}, { get: () => jest.fn(async () => undefined) }));
jest.mock('@/lib/storefront/revalidateTourStorefront', () => ({ revalidateStorefrontContent: jest.fn(), CATEGORY_PAGES_TAG: 'category-pages' }));
const mockMail = jest.fn(async () => undefined);
jest.mock('@/lib/email/emailService', () => ({ EmailService: new Proxy({}, { get: () => mockMail }) }));

import dbConnect from '@/lib/dbConnect';
import User, { type IUser } from '@/lib/models/user';
import Booking from '@/lib/models/Booking';
import HeroSettings from '@/lib/models/HeroSettings';
import { signAdminSessionToken } from '@/lib/auth/adminSession';
import { signToken } from '@/lib/jwt';
import { getDefaultPermissions, type AdminRole } from '@/lib/constants/adminPermissions';
import { PATCH as editMember, DELETE as removeMember } from '@/app/api/admin/team/[id]/route';
import { POST as invite } from '@/app/api/admin/team/route';
import { POST as resend } from '@/app/api/admin/team/[id]/resend-invitation/route';
import { DELETE as deactivate } from '@/app/api/admin/users/[id]/route';
import { GET as listUsers } from '@/app/api/admin/users/route';
import { GET as me } from '@/app/api/auth/me/route';
import { POST as changePassword } from '@/app/api/user/change-password/route';
import { GET as publicReviews } from '@/app/api/reviews/route';
import { GET as oneReview } from '@/app/api/reviews/[id]/route';
import { GET as tourReviews } from '@/app/api/tours/[tourId]/reviews/route';
import { GET as attractionPage } from '@/app/api/attraction-pages/[slug]/route';
import { GET as interestPage } from '@/app/api/interests/[slug]/route';
import { GET as publicHero } from '@/app/api/hero-settings/route';
import { GET as staffHero, PUT as saveHero } from '@/app/api/admin/hero-settings/route';
import { DELETE as deleteOffer, GET as listOffers, PUT as saveOffer } from '@/app/api/admin/special-offers/route';
import { GET as searchTour } from '@/app/api/admin/tours/search/route';
import { GET as manifest } from '@/app/api/admin/manifests/route';
import { GET as refundJob } from '@/app/api/cron/refund-reconciliation/route';

const env = { ...process.env };
let server: MongoMemoryServer;
let n = 0;
const id = () => new mongoose.Types.ObjectId();
type Person = { _id: mongoose.Types.ObjectId; email: string; role: string };
async function person(role: string, extra: Record<string, unknown> = {}): Promise<Person> {
  return await User.create({ firstName: 'Test', lastName: role, email: `person-${n += 1}@example.test`, role, permissions: getDefaultPermissions(role as AdminRole), twoFactorEnabled: true, ...extra } as never) as unknown as Person;
}
const staffToken = (who: Person) => signAdminSessionToken({ userId: String(who._id), email: who.email, role: who.role, permissions: [] });
const customerToken = (who: Person) => signToken({ sub: String(who._id), email: who.email, scope: 'customer' }, { expiresIn: '7d' });
const ask = (path: string, token?: string, method = 'GET', body?: unknown) => new NextRequest(`http://localhost${path}`, {
  method, headers: { host: 'localhost', origin: 'http://localhost', ...(token ? { cookie: `authToken=${token}` } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const at = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });
const stored = (who: Person) => User.findById(who._id).select('+password').lean<IUser>();
const edit = async (actor: Person, target: Person, body: unknown) =>
  editMember(ask(`/api/admin/team/${target._id}`, await staffToken(actor), 'PATCH', body), at({ id: String(target._id) }));

// A real database on a busy machine needs more than the five seconds of a unit test.
jest.setTimeout(60_000);

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri('eeo-staff-privacy');
  process.env.CRON_SECRET = 'privacy-cron-secret-not-real';
  process.env.STRIPE_SECRET_KEY = 'sk_test_not_a_real_key';
  await dbConnect();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
}, 120_000);
beforeEach(async () => {
  await mongoose.connection.db!.dropDatabase();
  mockMail.mockClear();
});
afterAll(async () => {
  jest.restoreAllMocks();
  await mongoose.disconnect();
  await server?.stop();
  process.env = env;
}, 60_000);

describe('team access cannot be raised above your own', () => {
  const lead = () => person('operations', { permissions: ['manageUsers', 'manageBookings'] });

  it.each([
    ['becoming a super administrator', { role: 'super_admin' }],
    ['becoming an administrator', { role: 'admin' }],
    ['taking a permission they do not hold', { permissions: ['manageUsers', 'manageBookings', 'managePayments'] }],
    ['taking a role whose set is wider', { role: 'content' }],
  ])('a team lead is refused: %s', async (_name, body) => {
    const actor = await lead();
    expect((await edit(actor, actor, body)).status).toBe(403);
    expect(await stored(actor)).toMatchObject({ role: 'operations', permissions: ['manageUsers', 'manageBookings'] });
  });

  it.each(['admin', 'super_admin'])('a team lead cannot set the password of, rename or switch off: %s', async (role) => {
    const actor = await lead();
    const target = await person(role, { password: 'unchanged-hash' });
    for (const body of [{ password: 'a-new-password' }, { firstName: 'Other' }, { isActive: false }]) {
      expect((await edit(actor, target, body)).status).toBe(403);
    }
    expect(await stored(target)).toMatchObject({ password: 'unchanged-hash', firstName: 'Test', isActive: true });
    const token = await staffToken(actor);
    expect((await removeMember(ask('/x', token, 'DELETE'), at({ id: String(target._id) }))).status).toBe(403);
    expect((await deactivate(ask('/x', token, 'DELETE'), at({ id: String(target._id) }))).status).toBe(403);
    expect(await stored(target)).toMatchObject({ role, isActive: true });
    expect(mockMail).not.toHaveBeenCalled();
  });

  it('an administrator runs the team but cannot make or change a super administrator', async () => {
    const [admin, owner, member] = [await person('admin'), await person('super_admin'), await person('support')];
    expect((await edit(admin, member, { permissions: ['manageBookings'] })).status).toBe(200);
    expect((await edit(admin, member, { role: 'super_admin' })).status).toBe(403);
    expect((await edit(admin, owner, { isActive: false })).status).toBe(403);
    expect((await edit(owner, admin, { role: 'super_admin' })).status).toBe(200);
  });

  it('nobody can invite, or resend an invitation for, more access than they have', async () => {
    const actor = await lead();
    const token = await staffToken(actor);
    const someone = { firstName: 'New', lastName: 'Person', email: 'new.person@example.com' };
    expect((await invite(ask('/x', token, 'POST', { ...someone, role: 'super_admin' }))).status).toBe(403);
    expect((await invite(ask('/x', token, 'POST', { ...someone, role: 'operations', permissions: ['managePayments'] }))).status).toBe(403);
    expect(await User.countDocuments({ email: someone.email })).toBe(0);
    const offered = await person('customer', { pendingAdminRole: 'admin', pendingAdminPermissions: ['managePayments'], pendingAdminScopes: ['main'], permissions: [] });
    expect((await resend(ask('/x', token, 'POST'), at({ id: String(offered._id) }))).status).toBe(403);
    expect((await removeMember(ask('/x', token, 'DELETE'), at({ id: String(offered._id) }))).status).toBe(403);
    expect(mockMail).not.toHaveBeenCalled();
    expect((await invite(ask('/x', token, 'POST', { ...someone, role: 'support', permissions: ['manageBookings'] }))).status).toBe(201);
  });

  it('keeps the last owner, refuses switching yourself off, and never hands permissions back', async () => {
    const owner = await person('super_admin');
    expect((await edit(owner, owner, { role: 'admin' })).status).toBe(409);
    expect((await edit(owner, owner, { isActive: false })).status).toBe(400);
    const member = await person('operations', { permissions: ['manageBookings'] });
    expect((await edit(owner, member, { permissions: [] })).status).toBe(400);
    expect((await edit(owner, member, { role: 'customer' })).status).toBe(400);
    expect(await stored(member)).toMatchObject({ role: 'operations', permissions: ['manageBookings'] });
    // A new role without a list brings that role's own set, not the old one.
    expect((await edit(owner, member, { role: 'content' })).status).toBe(200);
    expect((await stored(member))!.permissions).toEqual(getDefaultPermissions('content'));
  });

  it('counts bookings per person in the user list', async () => {
    const [admin, guest] = [await person('admin'), await person('customer')];
    await Booking.collection.insertMany([1, 2, 3].map((k) => ({ user: guest._id, bookingReference: `R${k}` })) as never);
    const rows = await (await listUsers(ask('/x', await staffToken(admin)))).json() as Array<{ email: string; bookingCount: number }>;
    expect(Object.fromEntries(rows.map((row) => [row.email, row.bookingCount]))).toEqual({ [guest.email]: 3, [admin.email]: 0 });
  });
});

describe('sessions end with the password behind them', () => {
  // A second must pass for an older sign-in to be older: tokens carry whole seconds.
  const aSecond = () => new Promise((done) => setTimeout(done, 1_100));

  it('changing the password signs out other devices and keeps this one', async () => {
    const guest = await person('customer', { password: await bcrypt.hash('old-password', 4) });
    const old = await customerToken(guest);
    expect((await me(ask('/api/auth/me', old))).status).toBe(200);
    await aSecond();
    const response = await changePassword(ask('/x', old, 'POST', { currentPassword: 'old-password', newPassword: 'new-password' }));
    expect(response.status).toBe(200);
    const fresh = response.cookies.get('authToken')!.value;
    expect((await me(ask('/api/auth/me', old))).status).toBe(401);
    expect((await me(ask('/api/auth/me', fresh))).status).toBe(200);
  });

  it('a wrong current password changes nothing', async () => {
    const guest = await person('customer', { password: await bcrypt.hash('old-password', 4) });
    const token = await customerToken(guest);
    expect((await changePassword(ask('/x', token, 'POST', { currentPassword: 'wrong', newPassword: 'new-password' }))).status).toBe(400);
    expect((await changePassword(ask('/x', token, 'POST', { currentPassword: { $ne: '' }, newPassword: 'new-password' }))).status).toBe(400);
    expect((await stored(guest))!.sessionsValidFrom).toBeUndefined();
    expect((await me(ask('/api/auth/me', token))).status).toBe(200);
  });

  it('a session stays ended after a member is switched off and on again', async () => {
    const [owner, member] = [await person('super_admin'), await person('admin')];
    const token = await staffToken(member);
    expect((await listUsers(ask('/x', token))).status).toBe(200);
    await aSecond();
    await edit(owner, member, { isActive: false });
    await edit(owner, member, { isActive: true });
    expect((await listUsers(ask('/x', token))).status).toBe(401);
    await aSecond();
    expect((await listUsers(ask('/x', await staffToken(member)))).status).toBe(200);
  });
});

describe('what a visitor sees of a review', () => {
  const PRIVATE = 'reviewer.private@example.test';
  const tour = id();
  const [shown, hiddenReview, foreign, oddName] = [id(), id(), id(), id()];
  beforeEach(async () => {
    const db = mongoose.connection.db!;
    const category = id();
    await db.collection('categories').insertOne({ _id: category, name: 'Diving', slug: 'diving', isPublished: true, tenantId: 'default' });
    await db.collection('tours').insertOne({ _id: tour, title: 'Reef day', slug: 'reef-day', isPublished: true, tenantId: 'default', category: [category] });
    await db.collection('attractionpages').insertOne({ title: 'Reef', slug: 'reef', pageType: 'category', categoryId: category, isPublished: true, tenantId: 'default' });
    const guest = await person('customer', { email: PRIVATE });
    const row = (extra: object) => ({ tour, user: guest._id, userName: 'Mona', userEmail: PRIVATE, rating: 5, comment: 'Lovely day out', verified: true, tenantId: 'default', createdAt: new Date(), ...extra });
    await db.collection('reviews').insertMany([
      row({ _id: shown }), row({ _id: hiddenReview, verified: false, comment: 'HIDDEN', user: id() }),
      row({ _id: foreign, tenantId: 'another-site', comment: 'FOREIGN', user: id() }), row({ _id: oddName, userName: PRIVATE, user: id() }),
    ]);
  });

  it.each([
    ['review list', () => publicReviews(ask(`/api/reviews?tourId=${tour}`))],
    ['trip reviews', () => tourReviews(ask('/x'), at({ tourId: String(tour) }))],
    ['attraction page', () => attractionPage(ask('/x'), at({ slug: 'reef' }))],
    ['interest page', () => interestPage(ask('/x'), at({ slug: 'diving' }))],
  ])('%s: approved reviews of this site only, never an address', async (_name, load) => {
    const response = await load();
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('Lovely day out');
    expect(text).toContain('Verified traveller');
    for (const secret of [PRIVATE, 'userEmail', 'HIDDEN', 'FOREIGN', 'happyCustomers']) expect(text).not.toContain(secret);
  });

  it('a hidden or foreign review cannot be opened by its id', async () => {
    const open = async (review: unknown) => (await oneReview(ask('/x'), at({ id: String(review) }))).status;
    expect([await open(shown), await open(hiddenReview), await open(foreign), await open('nonsense')]).toEqual([200, 404, 404, 400]);
    expect(await (await oneReview(ask('/x'), at({ id: String(shown) }))).text()).not.toContain(PRIVATE);
  });
});

describe('banners and offers of other sites', () => {
  const banner = (extra: object) => ({ isActive: true, currentActiveImage: '/a.jpg', backgroundImages: [{ desktop: '/a.jpg', alt: 'A', isActive: true }], title: { main: 'Ours', highlight: 'Egypt' }, ...extra });

  it('reads and saves only this site banner, whatever the order of records', async () => {
    const other = id();
    await HeroSettings.collection.insertMany([banner({ _id: other, tenantId: 'another-site', title: { main: 'Theirs', highlight: 'X' } }), banner({ tenantId: 'default' })] as never);
    const token = await staffToken(await person('content'));
    expect((await (await publicHero()).json()).data.title.main).toBe('Ours');
    expect((await (await staffHero(ask('/api/admin/hero-settings', token))).json()).data.title.main).toBe('Ours');
    const saved = await saveHero(ask('/api/admin/hero-settings', token, 'PUT', { _id: String(other), tenantId: 'another-site', isActive: false, title: { main: 'Edited', highlight: 'Egypt' } }));
    expect(saved.status).toBe(200);
    expect((await saveHero(ask('/api/admin/hero-settings', token, 'PUT', { $set: { title: 'x' } }))).status).toBe(400);
    const rows = await HeroSettings.collection.find({}).toArray();
    expect(rows.map((row) => [row.tenantId, row.title.main, row.isActive]).sort()).toEqual([['another-site', 'Theirs', true], ['default', 'Edited', true]]);
  });

  it('creating this site first banner leaves the others on', async () => {
    await HeroSettings.collection.insertOne(banner({ tenantId: 'another-site' }) as never);
    expect((await staffHero(ask('/api/admin/hero-settings', await staffToken(await person('content'))))).status).toBe(200);
    expect(await HeroSettings.countDocuments({ isActive: true })).toBe(2);
  });

  it('shows shared offers, changes only its own', async () => {
    const [own, shared, foreign] = [id(), id(), id()];
    const offer = (_id: unknown, tenantId: string) => ({ _id, tenantId, name: tenantId, type: 'percentage', discountValue: 10, startDate: new Date('2026-01-01'), endDate: new Date('2027-01-01'), isActive: true, code: tenantId });
    await mongoose.connection.db!.collection('specialoffers').insertMany([offer(own, 'default'), offer(shared, 'all'), offer(foreign, 'another-site')] as never);
    const token = await staffToken(await person('content'));
    const names = (await (await listOffers(ask('/api/admin/special-offers', token))).json()).data.map((row: { name: string }) => row.name).sort();
    expect(names).toEqual(['all', 'default']);
    const save = async (_id: unknown) => (await saveOffer(ask('/api/admin/special-offers', token, 'PUT', { _id: String(_id), name: 'Changed', tenantId: 'another-site' }))).status;
    const remove = async (_id: unknown) => (await deleteOffer(ask(`/api/admin/special-offers?id=${_id}`, token, 'DELETE'))).status;
    expect([await save(own), await save(shared), await save(foreign), await save('nonsense')]).toEqual([200, 403, 404, 400]);
    expect([await remove(shared), await remove(foreign), await remove(own)]).toEqual([403, 404, 200]);
    expect((await mongoose.connection.db!.collection('specialoffers').find({}).toArray()).map((row) => row.name).sort()).toEqual(['all', 'another-site']);
  });

  it('finds a tour by address on this site only', async () => {
    await mongoose.connection.db!.collection('tours').insertMany([{ title: 'Theirs', slug: 'x', tenantId: 'another-site' }, { title: 'Ours', slug: 'y', tenantId: 'default' }]);
    const token = await staffToken(await person('content'));
    expect((await searchTour(ask('/api/admin/tours/search?slug=x', token))).status).toBe(404);
    expect((await searchTour(ask('/api/admin/tours/search?slug=y', token))).status).toBe(200);
  });
});

describe('the day list for the guide', () => {
  it('names every traveller, leaves out cancelled bookings and sends no payment details', async () => {
    const tour = id();
    await mongoose.connection.db!.collection('tours').insertOne({ _id: tour, title: 'Reef day', tenantId: 'default' });
    const guest = await person('customer', { firstName: 'منى', lastName: 'Hassan', phone: '+20 1' });
    const row = (status: string, extra: object = {}) => ({ tour, user: guest._id, tenantId: 'default', date: new Date('2027-01-05T00:00:00Z'), time: '09:00', guests: 3, adultGuests: 2, childGuests: 1, status, bookingReference: status, paymentId: 'pi_secret', internalNotes: 'SECRET NOTE', totalPrice: 99, ...extra });
    await Booking.collection.insertMany([
      row('Confirmed', { hotelPickupDetails: 'Hotel lobby', customerPhone: '+20 2' }), row('Pending'), row('Cancelled'), row('Refunded'),
      row('Confirmed', { bookingReference: 'copy', duplicateOf: id() }), row('Confirmed', { bookingReference: 'theirs', tenantId: 'another-site' }), row('Confirmed', { bookingReference: 'no guest', user: id() }),
    ] as never);
    const token = await staffToken(await person('operations'));
    const response = await manifest(ask(`/api/admin/manifests?tourId=${tour}&date=2027-01-05`, token));
    const text = await response.clone().text();
    const { bookings } = await response.json();
    expect(bookings.map((b: { reference: string }) => b.reference).sort()).toEqual(['Confirmed', 'Pending', 'no guest']);
    expect(bookings[0]).toMatchObject({ name: 'منى Hassan', phone: '+20 2', party: '2 adults, 1 child', pickup: 'Hotel lobby', confirmed: true });
    expect(bookings.find((b: { reference: string }) => b.reference === 'Pending')).toMatchObject({ confirmed: false, phone: '+20 1' });
    expect(bookings.find((b: { reference: string }) => b.reference === 'no guest').name).toBe('Name not given');
    for (const secret of ['pi_secret', 'SECRET NOTE', 'totalPrice']) expect(text).not.toContain(secret);
    for (const bad of ['tourId=x&date=2027-01-05', `tourId=${tour}&date=today`, `tourId=${tour}`]) expect((await manifest(ask(`/api/admin/manifests?${bad}`, token))).status).toBe(400);
  });
});

it('the refund job leaves refunds the app service started alone', async () => {
  await Booking.collection.insertOne({ tenantId: 'default', refundState: 'pending', refundProviderIdempotencyKey: 'eeo-app-cancel:1', bookingReference: 'APP' } as never);
  const request = new NextRequest('http://localhost/x', { headers: { authorization: 'Bearer privacy-cron-secret-not-real' } });
  expect(await (await refundJob(request)).json()).toEqual({ success: true, inspected: 0, results: [] });
});

it('answers only once the mail about changed access has been handed over', async () => {
  const owner = await person('super_admin'); const staff = await person('operations');
  let handedOver = false;
  mockMail.mockImplementation(async () => { await new Promise((done) => setTimeout(done, 80)); handedOver = true; return undefined; });
  expect((await edit(owner, staff, { isActive: false })).status).toBe(200);
  expect(handedOver).toBe(true);
  handedOver = false;
  await removeMember(ask(`/api/admin/team/${staff._id}`, await staffToken(owner), 'DELETE'), at({ id: String(staff._id) }));
  expect(handedOver).toBe(true);
  mockMail.mockImplementation(async () => undefined);
});

it('a staff record read in part and saved keeps its role and permissions', async () => {
  const staff = await person('operations', { permissions: ['manageBookings'] });
  for (const fields of ['firstName', 'firstName role']) {
    const part = await User.findById(staff._id).select(fields);
    part!.set('lastName', `Changed ${fields.length}`);
    await part!.save();
    expect(await stored(staff)).toMatchObject({ role: 'operations', permissions: ['manageBookings'] });
  }
});
