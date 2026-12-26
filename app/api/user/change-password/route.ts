import { NextRequest, NextResponse } from 'next/server';
import User from '@/lib/models/user';
import bcrypt from 'bcryptjs';
import { authenticateCustomerSession } from '@/lib/auth/customerSession';
import { RESET_LINK_FIELDS } from '@/lib/auth/addressOwnership';
import { sessionsValidFromNow } from '@/lib/auth/sessionValidity';
import { signToken } from '@/lib/jwt';
import { getDefaultPermissions } from '@/lib/constants/adminPermissions';
import { EmailService } from '@/lib/email/emailService';

export async function POST(request: NextRequest) {
  try {
    const authentication = await authenticateCustomerSession(request);
    if (!authentication.success) return NextResponse.json({ error: authentication.error }, { status: authentication.statusCode });
    const userId = String(authentication.user._id);
    const user = await User.findOne({ _id: userId, isActive: true }).select('+password');
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 401 });
    if (!user.password) {
      return NextResponse.json({
        code: 'PASSWORD_SETUP_REQUIRED',
        error: 'Set your password through “Forgot password?” before changing it here.',
      }, { status: 409 });
    }

    // Parse request body
    const body = await request.json();
    const { currentPassword, newPassword } = body;

    // Validation
    if (!currentPassword || !newPassword) {
      return NextResponse.json({ error: 'Current password and new password are required' }, { status: 400 });
    }

    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length > 1_024) {
      return NextResponse.json({ error: 'Invalid data provided' }, { status: 400 });
    }

    if (newPassword.length < 8) {
      return NextResponse.json({ error: 'New password must be at least 8 characters long' }, { status: 400 });
    }

    if (currentPassword === newPassword) {
      return NextResponse.json({ error: 'New password must be different from current password' }, { status: 400 });
    }

    // Verify current password
    const isCurrentPasswordValid = await bcrypt.compare(currentPassword, user.password as string);

    if (!isCurrentPasswordValid) {
      return NextResponse.json({ error: 'Current password is incorrect' }, { status: 400 });
    }

    // Hash new password
    const saltRounds = 12; // Higher than the default 10 for better security
    const hashedNewPassword = await bcrypt.hash(newPassword, saltRounds);

    // Update password in database
    await User.findByIdAndUpdate(
      userId,
      // Whoever else is signed in with the old password is signed out.
      {
        $set: { password: hashedNewPassword, sessionsValidFrom: sessionsValidFromNow() },
        // A reset link mailed before the change could undo it for 15 minutes more.
        $unset: { ...RESET_LINK_FIELDS },
      },
      { runValidators: true, strict: false }
    );

    // Best-effort security notice to the account's own address. The password
    // is already changed; a mail failure must not report otherwise.
    try {
      await EmailService.sendPasswordChanged({
        customerName: `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'there',
        customerEmail: user.email,
        changedAt: `${new Date().toLocaleString('en-US', {
          timeZone: 'Africa/Cairo',
          year: 'numeric', month: 'long', day: 'numeric',
          hour: 'numeric', minute: '2-digit', hour12: true,
        })} (Cairo time)`,
        method: 'account-settings',
      });
    } catch (emailError) {
      console.error(
        'Password change notice not delivered:',
        emailError instanceof Error ? emailError.name : 'unknown_error',
      );
    }

    // This device keeps working: it gets a session issued after the cut-off.
    const permissions = user.permissions?.length ? user.permissions : getDefaultPermissions(user.role);
    const token = await signToken(
      {
        sub: userId,
        email: user.email,
        given_name: user.firstName,
        family_name: user.lastName,
        role: user.role,
        permissions,
        scope: 'customer',
      },
      { expiresIn: '7d' },
    );
    const response = NextResponse.json({ success: true, message: 'Password changed successfully' });
    response.cookies.set('authToken', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 7,
      path: '/',
    });
    return response;

  } catch (error) {
    console.error('Password change error:', error);
    
    if (error instanceof Error) {
      if ((error as Error).name === 'ValidationError') {
        return NextResponse.json({ error: 'Invalid data provided' }, { status: 400 });
      }
      
      if ((error as Error).name === 'CastError') {
        return NextResponse.json({ error: 'Invalid user ID' }, { status: 400 });
      }
    }

    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
