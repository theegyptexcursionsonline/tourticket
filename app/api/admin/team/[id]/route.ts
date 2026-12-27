import { withAdminAudit } from '@/lib/admin/adminAudit';
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import dbConnect from '@/lib/dbConnect';
import User, { type IUser } from '@/lib/models/user';
import { requireAdminAuth } from '@/lib/auth/adminAuth';
import {
  ADMIN_PERMISSIONS,
  ADMIN_ROLES,
  AdminPermission,
  AdminRole,
  getDefaultPermissions,
} from '@/lib/constants/adminPermissions';
import {
  ABOVE_AUTHORITY_MESSAGE,
  GRANT_ABOVE_AUTHORITY_MESSAGE,
  isWithinAuthority,
} from '@/lib/admin/teamAuthority';
import { sessionsValidFromNow } from '@/lib/auth/sessionValidity';
import { EmailService } from '@/lib/email/emailService';
import {
  clearPendingAdminGrant,
  hasPortalMembership,
  revokePortalScope,
} from '@/lib/admin/teamMembership';

type AdminUserSource = Pick<IUser, 'firstName' | 'lastName' | 'email' | 'role' | 'permissions' | 'isActive' | 'lastLoginAt' | 'createdAt'> & { _id: unknown };

const sanitize = (user: AdminUserSource) => ({
  id: String(user._id),
  _id: String(user._id),
  firstName: user.firstName,
  lastName: user.lastName,
  email: user.email,
  role: user.role,
  permissions: user.permissions || [],
  isActive: user.isActive,
  lastLoginAt: user.lastLoginAt,
  createdAt: user.createdAt,
});

const normalizePermissions = (
  requested: unknown,
  role: AdminRole,
): AdminPermission[] => {
  if (!Array.isArray(requested) || requested.length === 0) {
    return getDefaultPermissions(role);
  }

  return requested
    .filter((perm): perm is AdminPermission =>
      ADMIN_PERMISSIONS.includes(perm as AdminPermission),
    )
    .filter((value, index, self) => self.indexOf(value) === index);
};

const getPortalLink = () => {
  const base = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL || 'https://tourticket.app';
  return `${base.replace(/\/$/, '')}/admin`;
};

const getSupportEmail = () =>
  process.env.SUPPORT_EMAIL ||
  process.env.ADMIN_NOTIFICATION_EMAIL ||
  process.env.MAILGUN_FROM_EMAIL ||
  'support@tourticket.app';

const formatName = (user: Pick<IUser, 'firstName' | 'lastName'>) => `${user.firstName || ''} ${user.lastName || ''}`.trim();

async function PATCHHandler(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(request, { permissions: ['manageUsers'] });
  if (auth instanceof NextResponse) {
    return auth;
  }

  await dbConnect();

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, error: 'Invalid team member id' },
      { status: 400 },
    );
  }

  const updates = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    return NextResponse.json({ success: false, error: 'Invalid request body.' }, { status: 400 });
  }
  if (updates.role !== undefined
    && (typeof updates.role !== 'string' || updates.role === 'customer' || !ADMIN_ROLES.includes(updates.role as AdminRole))) {
    return NextResponse.json(
      { success: false, error: 'Choose a team role. To take someone off the team, remove them.' },
      { status: 400 },
    );
  }
  // An empty list would fall back to the role's full default set, so taking
  // away the last permission used to hand several back.
  if (updates.permissions !== undefined
    && (!Array.isArray(updates.permissions)
      || !updates.permissions.some((permission) => ADMIN_PERMISSIONS.includes(permission as AdminPermission)))) {
    return NextResponse.json(
      { success: false, error: 'Keep at least one permission, or deactivate or remove this person.' },
      { status: 400 },
    );
  }
  
  // NOTE: Using findById + save pattern for email notification logic.
  // While this has a theoretical race condition risk, it's acceptable for this use case
  // since team updates are infrequent and we need pre/post values for email notifications.
  // For high-frequency updates, consider using findByIdAndUpdate with versioning.
  const user = await User.findById(id).select('+password');

  if (!user || user.role === 'customer' || !hasPortalMembership(user, 'main')) {
    return NextResponse.json(
      { success: false, error: 'Team member not found' },
      { status: 404 },
    );
  }
  if (user.pendingAdminScopes?.includes('main')) {
    return NextResponse.json(
      { success: false, error: 'Accept or withdraw the pending invitation before editing access.' },
      { status: 409 },
    );
  }

  if (!isWithinAuthority(auth, user)) {
    return NextResponse.json({ success: false, error: ABOVE_AUTHORITY_MESSAGE }, { status: 403 });
  }

  const nextRole = (updates.role as AdminRole | undefined) ?? user.role;
  const nextPermissions = updates.permissions
    ? normalizePermissions(updates.permissions, nextRole)
    : nextRole !== user.role
      ? getDefaultPermissions(nextRole)
      : [...(user.permissions || [])];
  if (!isWithinAuthority(auth, { role: nextRole, permissions: nextPermissions })) {
    return NextResponse.json({ success: false, error: GRANT_ABOVE_AUTHORITY_MESSAGE }, { status: 403 });
  }

  const isSelf = String(user._id) === String(auth.userId);
  if (isSelf && updates.isActive === false) {
    return NextResponse.json(
      { success: false, error: 'You cannot deactivate your own account.' },
      { status: 400 },
    );
  }
  // Without an active owner nobody could restore access.
  if (user.role === 'super_admin' && user.isActive && (nextRole !== 'super_admin' || updates.isActive === false)) {
    const remainingOwners = await User.countDocuments({
      _id: { $ne: user._id },
      role: 'super_admin',
      isActive: true,
    });
    if (remainingOwners === 0) {
      return NextResponse.json(
        { success: false, error: 'This is the last owner account. Promote another owner first.' },
        { status: 409 },
      );
    }
  }

  if (typeof updates.firstName === 'string' && updates.firstName.trim()) user.firstName = updates.firstName.trim();
  if (typeof updates.lastName === 'string' && updates.lastName.trim()) user.lastName = updates.lastName.trim();
  const previousActive = user.isActive;
  const previousPermissions = [...(user.permissions || [])];
  
  if (typeof updates.isActive === 'boolean') {
    user.isActive = updates.isActive;
    if (!updates.isActive) user.sessionsValidFrom = sessionsValidFromNow();
  }

  user.role = nextRole;
  user.permissions = nextPermissions;

  if (updates.password) {
    if (typeof updates.password !== 'string' || updates.password.length < 8) {
      return NextResponse.json(
        { success: false, error: 'Password must be at least 8 characters.' },
        { status: 400 },
      );
    }
    user.password = await bcrypt.hash(updates.password, 10);
    user.sessionsValidFrom = sessionsValidFromNow();
  }

  await user.save();

  // Send email if access status changed. Awaited: the host stops a function once it has
  // answered, and a mail still on its way was lost with it.
  if (typeof updates.isActive === 'boolean' && updates.isActive !== previousActive) {
    await EmailService.sendAdminAccessUpdateEmail({
      inviteeName: formatName(user) || user.email,
      inviteeEmail: user.email,
      updatedBy: auth.email || 'Admin Team',
      action: user.isActive ? 'activated' : 'deactivated',
      isActivated: user.isActive,
      portalLink: getPortalLink(),
      supportEmail: getSupportEmail(),
    }).catch((error) => {
      console.error('Failed to send admin access update email', error);
    });
  }
  
  // Send email if permissions changed
  else if (updates.permissions && JSON.stringify(previousPermissions.sort()) !== JSON.stringify(user.permissions.sort())) {
    await EmailService.sendAdminAccessUpdateEmail({
      inviteeName: formatName(user) || user.email,
      inviteeEmail: user.email,
      updatedBy: auth.email || 'Admin Team',
      action: 'permissions_updated',
      permissions: Array.isArray(user.permissions) ? [...user.permissions] : undefined,
      isActivated: user.isActive,
      portalLink: getPortalLink(),
      supportEmail: getSupportEmail(),
    }).catch((error) => {
      console.error('Failed to send permission update email', error);
    });
  }

  return NextResponse.json({ success: true, data: sanitize(user) });
}

async function DELETEHandler(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminAuth(request, { permissions: ['manageUsers'] });
  if (auth instanceof NextResponse) {
    return auth;
  }

  await dbConnect();

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json(
      { success: false, error: 'Invalid team member id' },
      { status: 400 },
    );
  }

  const user = await User.findById(id).select('+invitationToken +invitationExpires');
  if (!user || (user.role === 'customer' && !user.pendingAdminRole)) {
    return NextResponse.json(
      { success: false, error: 'Team member not found' },
      { status: 404 },
    );
  }
  const hasPendingMainInvite = Boolean(
    user.pendingAdminRole && user.pendingAdminScopes?.includes('main'),
  );
  if (!hasPendingMainInvite && !hasPortalMembership(user, 'main')) {
    return NextResponse.json(
      { success: false, error: 'Team member not found' },
      { status: 404 },
    );
  }

  if (String(user._id) === String(auth.userId)) {
    return NextResponse.json(
      { success: false, error: 'You cannot remove your own admin access.' },
      { status: 400 },
    );
  }

  if (!isWithinAuthority(auth, user)
    || (hasPendingMainInvite && !isWithinAuthority(auth, { role: user.pendingAdminRole, permissions: user.pendingAdminPermissions }))) {
    return NextResponse.json({ success: false, error: ABOVE_AUTHORITY_MESSAGE }, { status: 403 });
  }

  // Withdrawing a pending offer must not touch any existing account, role,
  // password, booking, portal, or brand assignment.
  if (hasPendingMainInvite) {
    const withdrawn = await User.updateOne(
      {
        _id: user._id,
        pendingAdminRole: user.pendingAdminRole,
        pendingAdminScopes: 'main',
      },
      {
        $unset: {
          invitationToken: 1,
          invitationExpires: 1,
          ...clearPendingAdminGrant(1),
        },
      },
    );
    if (withdrawn.modifiedCount === 0) {
      return NextResponse.json(
        { success: false, error: 'The invitation changed. Refresh and try again.' },
        { status: 409 },
      );
    }
    return NextResponse.json({
      success: true,
      outcome: 'invitation_withdrawn',
      message: 'Invitation withdrawn. The existing account and access remain unchanged.',
    });
  }

  // Removing the last owner would leave the portal unadministrable.
  if (user.role === 'super_admin') {
    const remainingOwners = await User.countDocuments({
      _id: { $ne: user._id },
      role: 'super_admin',
      isActive: true,
    });
    if (remainingOwners === 0) {
      return NextResponse.json(
        { success: false, error: 'This is the last owner account. Promote another owner first.' },
        { status: 409 },
      );
    }
  }

  const revocation = revokePortalScope(user, 'main');

  // Withdrawing an unaccepted invitation removes the offer, nothing else.
  const update: Record<string, unknown> = {
    $unset: {
      invitationToken: 1,
      invitationExpires: 1,
      ...clearPendingAdminGrant(1),
    },
  };

  if (revocation.outcome === 'reverted_to_customer') {
    // Never delete the person. Bookings, profile and storefront sign-in belong
    // to them, not to the admin role being removed.
    update.$set = {
      role: 'customer',
      permissions: [],
    };
    (update.$unset as Record<string, unknown>).adminPortalScopes = 1;
  } else {
    update.$set = { adminPortalScopes: revocation.adminPortalScopes };
  }
  update.$addToSet = { formerAdminScopes: 'main' };

  await User.updateOne({ _id: user._id }, update);

  await EmailService.sendAdminAccessUpdateEmail({
    inviteeName: formatName(user) || user.email,
    inviteeEmail: user.email,
    updatedBy: auth.email || 'Admin Team',
    action: 'deleted',
    isActivated: false,
    portalLink: getPortalLink(),
    supportEmail: getSupportEmail(),
  }).catch((error) => {
    console.error('Failed to send admin access removal email', error);
  });

  return NextResponse.json({
    success: true,
    outcome: revocation.outcome,
    message: revocation.outcome === 'reverted_to_customer'
        ? 'Removed from the team. The account keeps its customer profile, bookings and sign-in.'
        : 'Removed from this portal. Their access to other portals is unchanged.',
  });
}

export const PATCH = withAdminAudit(PATCHHandler);
export const DELETE = withAdminAudit(DELETEHandler);
