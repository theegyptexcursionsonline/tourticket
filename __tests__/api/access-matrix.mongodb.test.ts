/** @jest-environment node */
import { execFileSync } from 'node:child_process';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { MongoMemoryServer } from 'mongodb-memory-server';

// Every address of the site against every kind of caller, through the real
// guards and a real database. An address that is not in the table fails the
// first test, so a new one cannot ship without saying who may use it.
jest.mock('@/lib/jwt', () => jest.requireActual('../../test-support/signedTokens.cjs'));
jest.mock('@/lib/algolia', () => new Proxy({}, { get: () => jest.fn(async () => undefined) }));
jest.mock('@/lib/storefront/revalidateTourStorefront', () => ({
  revalidateStorefrontContent: jest.fn(), revalidateTourStorefront: jest.fn(), revalidateCategoryPages: jest.fn(), CATEGORY_PAGES_TAG: 'category-pages',
}));

import dbConnect from '@/lib/dbConnect';
import User from '@/lib/models/user';
import { signAdminSessionToken } from '@/lib/auth/adminSession';
import { signToken } from '@/lib/jwt';
import { getDefaultPermissions, type AdminPermission, type AdminRole } from '@/lib/constants/adminPermissions';

type Need = AdminPermission[] | { any: AdminPermission[] };
const bookings: Need = ['manageBookings'];
const tours: Need = ['manageTours'];
const content: Need = ['manageContent'];
const users: Need = ['manageUsers'];

/** Staff addresses: the permission each asks for. `METHOD path` narrows to one method. */
const STAFF: Record<string, Need> = {
  'admin/attraction-pages': content, 'admin/attraction-pages/[id]': content,
  'admin/audit': ['manageAudit'],
  'admin/availability': tours,
  'admin/blog': content, 'admin/blog/[id]': content,
  'admin/bookings': bookings, 'admin/bookings/[id]': bookings, 'admin/bookings/[id]/cancel': bookings,
  'admin/bookings/[id]/refund': bookings, 'admin/bookings/[id]/resend-notification': bookings, 'admin/bookings/bulk-delete': bookings,
  'admin/checkout-settings': ['managePayments'],
  'admin/dashboard': ['manageDashboard'],
  'admin/destinations': content, 'admin/destinations/[id]': content, 'admin/destinations/[id]/duplicate': content,
  'admin/discounts': ['manageDiscounts'], 'admin/discounts/[id]': ['manageDiscounts'],
  'admin/hero-settings': content, 'admin/hero-settings/images': content, 'admin/hero-settings/images/reorder': content,
  'admin/hero-settings/images/[imageIndex]': content, 'admin/hero-settings/images/[imageIndex]/activate': content,
  'admin/internal-link-block': content,
  'admin/manifests': bookings,
  'admin/pages': content, 'admin/pages/convert': content, 'admin/pages/duplicate': content, 'admin/pages/options': content,
  'admin/reports': ['manageReports'],
  'admin/reviews': content, 'admin/reviews/[id]': content,
  'admin/special-offers': tours,
  'admin/support-requests': bookings,
  'admin/team': users, 'admin/team/[id]': users, 'admin/team/[id]/permanent': users, 'admin/team/[id]/resend-invitation': users, 'admin/team/cleanup': users,
  'admin/tours': tours, 'admin/tours/[id]': tours, 'admin/tours/[id]/duplicate': tours, 'admin/tours/clean-images': tours,
  'admin/tours/destinations': tours, 'admin/tours/destinations/[id]': tours, 'admin/tours/search': tours,
  'admin/tours/options': { any: ['manageTours', 'manageBookings'] },
  'admin/translate': content, 'admin/translate/status': content, 'admin/translate/stream': content,
  'admin/trash': ['manageTours', 'manageContent'],
  'admin/users': users, 'admin/users/[id]': users, 'admin/users/[id]/confirm-address': users,
  'tours/[tourId]/booking-options': tours,
  'upload': content, 'uploadhero': content,
  'POST categories': content, 'PUT categories/[id]': content, 'DELETE categories/[id]': content,
};
/** Any signed-in member of staff. */
const ANY_STAFF = ['admin/auth/me', 'admin/2fa'];
/** Signed-in customers, for their own records. */
const CUSTOMER = [
  'auth/me', 'auth/platform-session', 'bookings/[id]', 'bookings/[id]/cancel', 'tours/[tourId]/reviews/check',
  'user/address-code', 'user/bookings', 'user/cart', 'user/change-password', 'user/profile', 'user/wishlist',
  'PUT reviews/[id]', 'DELETE reviews/[id]', 'POST tours/[tourId]/reviews', 'GET bookings',
];
/** Other systems, each with its own key. No session of ours opens these. */
const MACHINE = [
  'admin/content/blog', 'admin/content/blog/[slug]', 'admin/content/blog/archive', 'admin/content/category', 'admin/content/category/[slug]',
  'admin/content/destination', 'admin/content/destination/[slug]', 'admin/content/tour', 'admin/content/tour/[slug]',
  'cron/booking-events', 'cron/inventory-holds', 'cron/pricing-summaries', 'cron/refund-reconciliation', 'cron/trip-completion', 'cron/trip-reminders', 'cron/two-factor-rekey',
  'internal/booking-feed', 'POST mcp/support',
  'mobile/v1/commerce/commit', 'mobile/v1/commerce/release',
  'v1/revenue/bookings', 'v1/revenue/catalog', 'v1/revenue/departures', 'v1/revenue/prices/[executionId]', 'v1/revenue/prices/[executionId]/rollback',
  'v1/revenue/prices/apply', 'v1/revenue/prices/effective',
];
/** Open to visitors on purpose. Reads here send public content only; writes are limited or carry their own proof. */
const OPEN = [
  'admin/login', 'admin/accept-invitation', 'algolia/sync', 'attraction-pages', 'attraction-pages/[slug]', 'attractions', 'attractions-interests',
  'auth/forgot-password', 'auth/login', 'auth/login/readiness', 'auth/logout', 'auth/reset-password', 'auth/signup', 'avatars/[name]',
  'blog/[slug]/comments', 'blog/[slug]/like', 'blog/latest', 'blog/list', 'booking/verify/[reference]', 'POST bookings', 'careers', 'catalogue/export',
  'GET categories', 'GET categories/[id]', 'categories/pages', 'checkout', 'checkout/config', 'checkout/create-checkout-session', 'checkout/create-payment-intent',
  'checkout/receipt', 'checkout/session-status', 'contact', 'destinations', 'discounts/verify', 'hero-settings', 'interests', 'interests/[slug]',
  'GET mcp/support', 'mobile/v1/commerce/availability', 'mobile/v1/commerce/hold', 'mobile/v1/commerce/quote', 'v1/revenue/readiness', 'mobile-auth/reset-password', 'navigation/internal-links', 'reviews', 'GET reviews/[id]', 'search/algolia', 'search/live', 'search/on-sale', 'search/tours',
  'sentry-example-api', 'subscribe', 'technology/status', 'tours/[tourId]/addons', 'tours/[tourId]/availability', 'tours/[tourId]/options', 'tours/[tourId]/panel', 'tours/[tourId]/quote',
  'GET tours/[tourId]/reviews', 'tours/[tourId]/stop-sales', 'tours/list', 'tours/public', 'unsubscribe/[token]', 'version', 'webhooks/stripe',
];

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
type Handler = (request: NextRequest, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'app/api'], { encoding: 'utf8' })
  .split('\n').filter((file) => /^app\/api\/.+\/route\.ts$/.test(file)).map((file) => file.slice('app/api/'.length, -'/route.ts'.length));
const routes: Array<{ path: string; method: string; handler: Handler }> = [];
const listed = (table: string[], path: string, method: string) => table.includes(path) || table.includes(`${method} ${path}`);
const needOf = (path: string, method: string) => STAFF[path] ?? STAFF[`${method} ${path}`];
const ID = '507f1f77bcf86cd799439011';

const call = (route: { path: string; method: string; handler: Handler }, token?: string, headers: Record<string, string> = { origin: 'http://localhost' }) => {
  const params = Object.fromEntries(Array.from(route.path.matchAll(/\[(\w+)\]/g), ([, name]) => [name, name === 'imageIndex' ? '0' : ID]));
  const address = route.path.replace(/\[(\w+)\]/g, (_, name) => params[name]);
  return route.handler(new NextRequest(`http://localhost/api/${address}`, {
    method: route.method,
    headers: { host: 'localhost', 'content-type': 'application/json', ...headers, ...(token ? { cookie: `authToken=${token}` } : {}) },
    ...(['GET', 'DELETE'].includes(route.method) ? {} : { body: '{}' }),
  }), { params: Promise.resolve(params) });
};

const env = { ...process.env };
let server: MongoMemoryServer;
const tokens: Record<string, string> = {};
let count = 0;
async function person(role: string, extra: Record<string, unknown> = {}) {
  const user = await User.create({ firstName: 'Test', lastName: role, email: `matrix-${count += 1}@example.test`, role, permissions: getDefaultPermissions(role as AdminRole), twoFactorEnabled: true, ...extra } as never) as unknown as { _id: unknown; email: string };
  return role === 'customer'
    ? signToken({ sub: String(user._id), email: user.email, scope: 'customer', role }, { expiresIn: '1h' })
    : signAdminSessionToken({ userId: String(user._id), email: user.email, role, permissions: [] });
}

// A real database on a busy machine needs more than the five seconds of a unit test.
jest.setTimeout(60_000);

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri('eeo-access-matrix');
  process.env.CRON_SECRET = 'matrix-cron-secret-not-real';
  await dbConnect();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  for (const path of files) {
    const loaded = await import(`@/app/api/${path}/route`) as Record<string, Handler>;
    for (const method of METHODS) if (loaded[method]) routes.push({ path, method, handler: loaded[method] });
  }
  for (const role of ['customer', 'operations', 'content', 'support', 'admin', 'super_admin']) tokens[role] = await person(role);
  tokens.suspended = await person('super_admin', { isActive: false });
  tokens.otherPortal = await person('admin', { adminPortalScopes: ['multiTenant'] });
  tokens.noSecondStep = await person('admin', { twoFactorEnabled: false });
  tokens.passwordChanged = await person('super_admin', { sessionsValidFrom: new Date(Date.now() + 60_000) });
  tokens.removed = await person('admin');
  await User.deleteOne({ email: `matrix-${count}@example.test` });
  tokens.suspendedCustomer = await person('customer', { isActive: false });
  tokens.passwordChangedCustomer = await person('customer', { sessionsValidFrom: new Date(Date.now() + 60_000) });
}, 300_000);
afterAll(async () => {
  jest.restoreAllMocks();
  await mongoose.disconnect();
  await server?.stop();
  process.env = env;
}, 60_000);

const failures = async (list: typeof routes, check: (route: typeof routes[number]) => Promise<string | null>) => {
  const wrong: string[] = [];
  for (const route of list) {
    const problem = await check(route);
    if (problem) wrong.push(`${route.method} ${route.path}: ${problem}`);
  }
  return wrong;
};
const expectStatus = (token: string | undefined, allowed: number[]) => async (route: typeof routes[number]) => {
  const { status } = await call(route, token);
  return allowed.includes(status) ? null : `answered ${status}`;
};
const staffRoutes = () => routes.filter(({ path, method }) => needOf(path, method));

describe('who may use each address', () => {
  it('has every address in exactly one list', () => {
    expect(routes.length).toBeGreaterThan(190);
    const wrong = routes.filter(({ path, method }) => [
      Boolean(needOf(path, method)), listed(ANY_STAFF, path, method), listed(CUSTOMER, path, method), listed(MACHINE, path, method), listed(OPEN, path, method),
    ].filter(Boolean).length !== 1).map(({ path, method }) => `${method} ${path}`);
    expect(wrong).toEqual([]);
  });

  it.each(['signed out', 'customer', 'suspended', 'removed', 'passwordChanged'])('staff addresses answer 401 to: %s', async (who) => {
    expect(await failures([...staffRoutes(), ...routes.filter(({ path }) => ANY_STAFF.includes(path))], expectStatus(tokens[who], [401]))).toEqual([]);
  }, 120_000);

  it.each(['otherPortal', 'noSecondStep'])('staff addresses answer 403 to: %s', async (who) => {
    expect(await failures(staffRoutes(), expectStatus(tokens[who], [403]))).toEqual([]);
  }, 120_000);

  it.each(['operations', 'content', 'support'] as const)('%s is refused everywhere its permissions do not reach', async (role) => {
    const held = getDefaultPermissions(role);
    const lacking = staffRoutes().filter(({ path, method }) => {
      const need = needOf(path, method)!;
      return Array.isArray(need) ? !need.every((permission) => held.includes(permission)) : !need.any.some((permission) => held.includes(permission));
    });
    expect(lacking.length).toBeGreaterThan(20);
    expect(await failures(lacking, expectStatus(tokens[role], [403]))).toEqual([]);
  }, 120_000);

  it.each(['operations', 'content', 'support', 'admin', 'super_admin'] as const)('%s can open the lists its permissions cover', async (role) => {
    const held = getDefaultPermissions(role);
    const open = staffRoutes().filter(({ path, method }) => {
      const need = needOf(path, method)!;
      return method === 'GET' && (Array.isArray(need) ? need.every((permission) => held.includes(permission)) : need.any.some((permission) => held.includes(permission)));
    });
    expect(open.length).toBeGreaterThan(3);
    expect(await failures(open, async (route) => {
      const { status } = await call(route, tokens[role]);
      return status === 401 || status === 403 || status >= 500 ? `answered ${status}` : null;
    })).toEqual([]);
  }, 120_000);

  it('refuses a staff change sent from another website', async () => {
    const writes = staffRoutes().filter(({ method }) => method !== 'GET');
    expect(await failures(writes, async (route) => {
      const { status } = await call(route, tokens.super_admin, { origin: 'https://elsewhere.example' });
      return status === 403 ? null : `answered ${status}`;
    })).toEqual([]);
  }, 120_000);

  it.each(['signed out', 'suspendedCustomer', 'passwordChangedCustomer', 'super_admin'])('customer addresses answer 401 to: %s', async (who) => {
    const list = routes.filter(({ path, method }) => listed(CUSTOMER, path, method)
      // Staff with booking rights may list bookings here too.
      && !(who === 'super_admin' && path === 'bookings'));
    expect(list.length).toBeGreaterThan(15);
    // One address answers "no" instead of refusing: may this visitor review the tour?
    expect(await failures(list, async (route) => {
      const response = await call(route, tokens[who]);
      if (response.status === 401) return null;
      const body = await response.json() as Record<string, unknown>;
      // Nobody signed in, and no session presented: the page is told just that.
      if (route.path === 'auth/platform-session' && !tokens[who]) return body.signedIn === false && body.user === null ? null : 'named a user';
      if (route.path !== 'tours/[tourId]/reviews/check') return `answered ${response.status}`;
      return Object.values(body).includes(true) && !body.success ? 'said yes' : null;
    })).toEqual([]);
  }, 120_000);

  it('no open address sends a staff name, a staff mail address or a reviewer mail address', async () => {
    const staff = { id: 'STAFF-ID-SECRET', name: 'STAFF-NAME-SECRET', email: 'staff.secret@example.test' };
    const by = { createdBy: staff, updatedBy: staff, archivedBy: 'STAFF-ID-SECRET' };
    const db = mongoose.connection.db!;
    const _id = new mongoose.Types.ObjectId(ID);
    const live = { isPublished: true, tenantId: 'default', featured: true, description: 'Shown to visitors', slug: ID };
    await db.collection('destinations').insertOne({ _id, name: 'Cairo', country: 'Egypt', ...live, ...by });
    await db.collection('categories').insertOne({ _id, name: 'Diving', ...live, ...by });
    await db.collection('attractionpages').insertMany([
      { _id, title: 'Reef', pageType: 'category', categoryId: _id, ...live, ...by },
      { title: 'Museum', pageType: 'attraction', ...live, slug: 'museum', ...by },
    ]);
    await db.collection('tours').insertOne({ _id, title: 'Reef day', category: [_id], destination: _id, isFeatured: true, discountPrice: 50, image: 'https://img.test/a.jpg', bookingOptions: [{ type: 'Per Person', price: 50, label: 'Shared' }], availability: { type: 'daily', slots: [] }, ...live, ...by });
    await db.collection('reviews').insertOne({ tour: _id, user: _id, userName: 'Mona', userEmail: 'staff.secret@example.test', rating: 5, comment: 'Lovely', verified: true, tenantId: 'default' });
    let shown = 0;
    const open = routes.filter(({ path, method }) => method === 'GET' && listed(OPEN, path, method) && !['technology/status', 'sentry-example-api'].includes(path));
    const wrong = await failures(open, async (route) => {
      const text = await (await call(route)).text();
      if (/Reef|Cairo|Diving/.test(text)) shown += 1;
      return /SECRET|staff\.secret/.test(text) ? 'sent staff details' : null;
    });
    expect(wrong).toEqual([]);
    // The check means nothing unless the records were really in the answers.
    expect(shown).toBeGreaterThan(12);
  }, 120_000);

  it.each(['signed out', 'customer', 'super_admin'])('addresses for other systems refuse: %s', async (who) => {
    const list = routes.filter(({ path, method }) => listed(MACHINE, path, method));
    expect(list.length).toBeGreaterThan(25);
    expect(await failures(list, expectStatus(tokens[who], [401, 403, 503]))).toEqual([]);
  }, 120_000);
});
