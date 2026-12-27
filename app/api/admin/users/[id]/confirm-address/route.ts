import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { registerAdminAuditDetail, withAdminAudit } from '@/lib/admin/adminAudit';
import { IDENTITY_CHECKS, REASON_MAX, REASON_MIN, isIdentityCheck } from '@/lib/admin/confirmAddress';
import { ABOVE_AUTHORITY_MESSAGE, isWithinAuthority } from '@/lib/admin/teamAuthority';
import { isAddressCode } from '@/lib/auth/addressCode';
import { requireAdminAuth } from '@/lib/auth/adminAuth';
import { bookingsVisibleTo } from '@/lib/bookings/addressOwner';
import dbConnect from '@/lib/dbConnect';
import Booking from '@/lib/models/Booking';
import User from '@/lib/models/user';
import { consumeAbuseLimit } from '@/lib/security/distributedAbuseLimit';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };
const refuse = (status: number, code: string, error: string) => NextResponse.json({ success: false, code, error }, { status });

/**
 * A colleague confirms the address of a guest who cannot open the mailbox. The
 * guest's earlier bookings then appear in the account (lib/bookings/addressOwner),
 * so it takes both: the code shown inside the account, and a check of the person.
 * Sends no mail and changes no booking.
 */
async function accountFor(id: string, actor: { userId: string; role: string; permissions: string[] }) {
  if (!mongoose.isValidObjectId(id)) return refuse(400, 'INVALID_ID', 'Invalid user ID');
  if (id === actor.userId) return refuse(403, 'OWN_ACCOUNT', 'You cannot confirm your own address.');
  const account = await User.findById(id).select('role permissions isActive emailVerified isGuestProfile +password +firebaseUid')
    .lean<{ _id: unknown; role?: string; permissions?: string[]; isActive?: boolean; emailVerified?: boolean; password?: string; firebaseUid?: string } | null>();
  if (!account) return refuse(404, 'NOT_FOUND', 'User not found');
  if (account.role !== 'customer') return refuse(403, 'NOT_A_CUSTOMER', 'Only guest accounts can be confirmed here. A colleague confirms the address through the invitation or a new password.');
  if (!isWithinAuthority(actor, account)) return refuse(403, 'ABOVE_AUTHORITY', ABOVE_AUTHORITY_MESSAGE);
  if (account.isActive === false) return refuse(409, 'SWITCHED_OFF', 'This account is switched off.');
  if (!account.password && !account.firebaseUid) return refuse(409, 'NO_SIGN_IN', 'Nobody can sign in to this account yet, so there is nothing to confirm.');
  return account;
}

async function counts(id: string) {
  const [all, shown] = await Promise.all([
    Booking.countDocuments({ user: id }),
    Booking.countDocuments(bookingsVisibleTo({ _id: id, emailVerified: false })),
  ]);
  return { shownNow: shown, willAppear: all - shown };
}

export async function GET(request: NextRequest, { params }: Context) {
  const auth = await requireAdminAuth(request, { permissions: ['manageUsers'] });
  if (auth instanceof NextResponse) return auth;
  await dbConnect();
  const { id } = await params;
  const account = await accountFor(id, auth);
  if (account instanceof NextResponse) return account;
  if (account.emailVerified === true) return refuse(409, 'ALREADY_CONFIRMED', 'This address is already confirmed.');
  return NextResponse.json({ success: true, ...(await counts(id)) }, { headers: { 'Cache-Control': 'no-store' } });
}

async function POSTHandler(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const audit = (detail: { summary: string; changes?: { field: string; before?: string | boolean; after?: string | number | boolean }[] }) =>
    registerAdminAuditDetail({ action: 'execute', resourceType: 'users', resourceId: id, replaceCapturedInput: true, changedFields: detail.changes?.map(({ field }) => field), ...detail });
  // Before the permission check, so a refused colleague is recorded in these words too.
  audit({ summary: 'Tried to confirm a guest address' });
  const auth = await requireAdminAuth(request, { permissions: ['manageUsers'] });
  if (auth instanceof NextResponse) return auth;

  await dbConnect();
  const account = await accountFor(id, auth);
  if (account instanceof NextResponse) return account;

  // `guestCode`: the audit log leaves out every field with "guest" in its name.
  const body = await request.json().catch(() => null) as { reason?: unknown; check?: unknown; guestCode?: unknown; expectedToAppear?: unknown } | null;
  const reason = typeof body?.reason === 'string' ? body.reason.replace(/\s+/g, ' ').trim() : '';
  const check = body?.check;
  if (reason.length < REASON_MIN || reason.length > REASON_MAX) return refuse(400, 'REASON_REQUIRED', `Write a reason of ${REASON_MIN} to ${REASON_MAX} characters.`);
  if (!isIdentityCheck(check)) return refuse(400, 'CHECK_REQUIRED', 'Choose how you checked the person.');

  const already = () => {
    audit({ summary: 'Guest address was already confirmed; nothing changed' });
    return NextResponse.json({ success: true, replayed: true, message: 'This address was already confirmed. Nothing was changed.' });
  };
  if (account.emailVerified === true) return already();

  const rate = await consumeAbuseLimit({ scope: 'confirm-address:account', identity: id, limit: 5, windowMs: 60 * 60_000 });
  if (!rate.allowed) return refuse(429, 'TOO_MANY_TRIES', 'Too many tries for this account. Wait an hour, then ask the guest for a new code.');
  if (!isAddressCode(id, body?.guestCode)) return refuse(422, 'WRONG_CODE', 'This is not the code shown in the guest’s account. Ask them to read it again from My Bookings.');

  const { willAppear } = await counts(id);
  if (body?.expectedToAppear !== willAppear) return refuse(409, 'COUNT_CHANGED', 'The number of bookings has changed. Look at it again before you confirm.');

  // One step for the confirmation and its record; a second press or colleague matches nothing.
  const { modifiedCount } = await User.updateOne(
    { _id: id, role: 'customer', isActive: { $ne: false }, emailVerified: { $ne: true } },
    { $set: { emailVerified: true, addressConfirmedByStaff: { by: auth.userId, name: auth.name || auth.email || '', at: new Date(), check, reason } } },
  );
  if (modifiedCount !== 1) {
    const now = await User.findById(id).select('emailVerified').lean<{ emailVerified?: boolean } | null>();
    return now?.emailVerified === true ? already() : refuse(409, 'ACCOUNT_CHANGED', 'This account was changed meanwhile. Open it again.');
  }

  audit({
    summary: `Confirmed a guest address; ${willAppear} earlier ${willAppear === 1 ? 'booking' : 'bookings'} now shown`,
    changes: [
      { field: 'emailVerified', before: false, after: true },
      { field: 'checkedBy', after: IDENTITY_CHECKS[check] },
      { field: 'reason', after: reason },
      { field: 'bookingsNowShown', after: willAppear },
    ],
  });
  return NextResponse.json({ success: true, appeared: willAppear, message: 'Address confirmed.' });
}

export const POST = withAdminAudit(POSTHandler);
