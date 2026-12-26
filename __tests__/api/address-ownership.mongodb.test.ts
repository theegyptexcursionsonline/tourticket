/** @jest-environment node */
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { MongoMemoryServer } from 'mongodb-memory-server';

// Real routes and a real database. Only mail, the distributed counter and the
// audit writer are stand-ins.
jest.mock('@/lib/jwt', () => jest.requireActual('../../test-support/signedTokens.cjs'));
const mockResetMail = jest.fn(async (_to: string, _url: string) => undefined);
jest.mock('@/lib/mailgun', () => ({ sendPasswordResetEmail: (to: string, url: string) => mockResetMail(to, url) }));
jest.mock('@/lib/email/emailService', () => ({ EmailService: { sendPasswordChanged: jest.fn(async () => undefined) } }));
jest.mock('@/lib/security/distributedAbuseLimit', () => ({ enforcePublicActionLimits: jest.fn(async () => ({ allowed: true })) }));

import User from '@/lib/models/user';
import { authenticateCustomerSession } from '@/lib/auth/customerSession';
import { POST as accept, GET as offer } from '@/app/api/admin/accept-invitation/route';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as forgot } from '@/app/api/auth/forgot-password/route';
import { POST as reset } from '@/app/api/auth/reset-password/route';
import { POST as changePassword } from '@/app/api/user/change-password/route';

const EMAIL = 'colleague@company.test';
const OLD = 'the-strangers-password';
const NEW = 'my-own-new-password';
const INVITE = 'a'.repeat(64);
let hash = '';
let mongo: MongoMemoryServer;

// A real database on a busy machine needs more than the five seconds of a unit test.
jest.setTimeout(60_000);

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri('ownership');
  process.env.NEXT_PUBLIC_BASE_URL = 'https://example.test';
  process.env.MAILGUN_API_KEY = 'x';
  process.env.MAILGUN_DOMAIN = 'x.test';
  await mongoose.connect(process.env.MONGODB_URI);
  hash = await bcrypt.hash(OLD, 4);
}, 60_000);
afterEach(async () => { await User.collection.deleteMany({}); mockResetMail.mockClear(); });
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); }, 60_000);

const post = (path: string, body: object, token?: string) => new NextRequest(`https://example.test${path}`, {
  method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}`, cookie: `authToken=${token}` } : {}) },
});
const stored = () => User.collection.findOne({ email: EMAIL });
const account = (extra: object = {}) => User.collection.insertOne({
  email: EMAIL, password: hash, firstName: 'Mallory', lastName: 'Stranger', role: 'customer', permissions: [], isActive: true, isGuestProfile: false, emailVerified: false,
  phone: '+100', country: 'XX', bio: 'stranger', deviceTokens: [{ token: 'strangers-phone', platform: 'ios' }], firebaseUid: 'strangers-uid', tokenVersion: 3, wishlist: [], createdAt: new Date(), ...extra,
} as never);
const invited = { invitationToken: INVITE, invitationExpires: new Date(Date.now() + 86_400_000), pendingAdminRole: 'operations', pendingAdminPermissions: ['manageBookings'], pendingAdminScopes: ['main'] };
const signIn = async (password: string) => { const res = await login(post('/api/auth/login', { email: EMAIL, password })); return { status: res.status, token: (await res.json()).token as string }; };
const works = async (token: string) => (await authenticateCustomerSession(post('/x', {}, token))).success;

describe('a team invitation to an address somebody else had signed up with', () => {
  it('asks for a password of its own, and the old one never becomes a staff password', async () => {
    await account(invited);
    const stranger = await signIn(OLD);
    expect(await works(stranger.token)).toBe(true);

    const shown = await (await offer(new NextRequest(`https://example.test/api/admin/accept-invitation?token=${INVITE}`))).json();
    expect(shown.user.requiresPasswordSetup).toBe(true);
    expect((await accept(post('/x', { token: INVITE }))).status).toBe(400);
    expect((await stored())?.role).toBe('customer');

    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect((await accept(post('/x', { token: INVITE, password: NEW }))).status).toBe(200);
    const after = (await stored())!;
    expect(after).toMatchObject({ role: 'operations', permissions: ['manageBookings'], emailVerified: true, isActive: true, tokenVersion: 4 });
    expect(await bcrypt.compare(OLD, after.password as string)).toBe(false);
    expect(await bcrypt.compare(NEW, after.password as string)).toBe(true);
    for (const field of ['firebaseUid', 'deviceTokens', 'phone', 'country', 'bio', 'invitationToken', 'pendingAdminRole']) expect(after).not.toHaveProperty(field);
    expect(await works(stranger.token)).toBe(false);
  });

  it('leaves a confirmed customer everything: password, sessions, phone', async () => {
    await account({ ...invited, emailVerified: true });
    expect((await (await offer(new NextRequest(`https://example.test/x?token=${INVITE}`))).json()).user.requiresPasswordSetup).toBe(false);
    expect((await accept(post('/x', { token: INVITE }))).status).toBe(200);
    expect(await stored()).toMatchObject({ role: 'operations', password: hash, phone: '+100', tokenVersion: 3, firebaseUid: 'strangers-uid' });
    expect(await stored()).not.toHaveProperty('sessionsValidFrom');
  });

  it('accepted twice at once, counts once', async () => {
    await account(invited);
    const answers = await Promise.all([accept(post('/x', { token: INVITE, password: NEW })), accept(post('/x', { token: INVITE, password: NEW }))]);
    expect(answers.map((a) => a.status).sort()).not.toEqual([200, 200]);
    expect(answers.filter((a) => a.status === 200)).toHaveLength(1);
    expect((await stored())?.tokenVersion).toBe(4);
  });
});

describe('a sign-in checked while the password is being replaced', () => {
  it('gets no session', async () => {
    await account({ emailVerified: true });
    const compare = jest.spyOn(bcrypt, 'compare').mockImplementationOnce((async () => {
      await User.collection.updateOne({ email: EMAIL }, { $unset: { password: '' } });
      return true;
    }) as never);
    expect((await signIn(OLD)).status).toBe(401);
    compare.mockRestore();
  });

  it('clears the failed attempts of an ordinary one', async () => {
    await account({ emailVerified: true, adminLoginAttempts: 3, adminLockUntil: new Date(Date.now() - 1000) });
    expect((await signIn(OLD)).status).toBe(200);
    expect(await stored()).toMatchObject({ adminLoginAttempts: 0, lastLoginAt: expect.any(Date) });
    expect(await stored()).not.toHaveProperty('adminLockUntil');
  });
});

describe('mailed reset links', () => {
  const ask = () => forgot(post('/api/auth/forgot-password', { email: EMAIL }));
  const link = (call: number) => new URL(mockResetMail.mock.calls[call][1]).searchParams.get('token')!;
  const use = (token: string, password = NEW) => reset(post('/x', { token, password, confirmPassword: password }));
  const linkFields = ['passwordResetTokenHash', 'passwordResetToken', 'passwordResetExpires'];

  it('end when the password is changed in the account, the app\'s as well', async () => {
    await account({ emailVerified: true });
    const { token } = await signIn(OLD);
    await ask();
    await User.collection.updateOne({ email: EMAIL }, { $set: { passwordResetToken: 'link-of-the-app' } });
    expect((await changePassword(post('/x', { currentPassword: OLD, newPassword: 'changed-password-1' }, token))).status).toBe(200);
    for (const field of linkFields) expect(await stored()).not.toHaveProperty(field);
    expect((await use(link(0))).status).toBe(400);
    expect((await signIn('changed-password-1')).status).toBe(200);
  });

  it('a new one does not give an old one of the app its time back', async () => {
    await account({ passwordResetToken: 'link-of-the-app', passwordResetExpires: new Date(Date.now() - 86_400_000) });
    await ask();
    expect(await stored()).not.toHaveProperty('passwordResetToken');
    expect((await use(link(0))).status).toBe(200);
    for (const field of linkFields) expect(await stored()).not.toHaveProperty(field);
  });

  it('one that could not be mailed leaves the one before it working', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await account({ emailVerified: true });
    await ask();
    mockResetMail.mockRejectedValueOnce(new Error('down'));
    expect((await ask()).status).toBe(202);
    expect((await use(link(1))).status).toBe(400);
    expect((await use(link(0))).status).toBe(200);
    quiet.mockRestore();
  });
});
