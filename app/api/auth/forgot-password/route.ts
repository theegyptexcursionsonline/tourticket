import { NextRequest, NextResponse } from 'next/server';
import type { Types } from 'mongoose';
import dbConnect from '@/lib/dbConnect';
import User from '@/lib/models/user';
import { RESET_LINK_FIELDS } from '@/lib/auth/addressOwnership';
import { buildResetUrl, createResetToken } from '@/lib/auth/passwordReset';
import { sendPasswordResetEmail } from '@/lib/mailgun';
import { enforcePublicActionLimits } from '@/lib/security/distributedAbuseLimit';
import { normalizeEmail, PublicInputError, readBoundedJson } from '@/lib/security/publicInput';

export const dynamic = 'force-dynamic';

const GENERIC_MESSAGE = 'If an eligible account exists and email delivery succeeds, reset instructions will arrive shortly.';

function noStoreJson(body: Record<string, unknown>, status: number, retryAfter?: number) {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      ...(retryAfter ? { 'Retry-After': String(retryAfter) } : {}),
    },
  });
}

function configuredBaseUrl(): string {
  const value = process.env.NEXT_PUBLIC_BASE_URL;
  if (!value) throw new Error('password_reset_base_url_missing');
  const parsed = new URL(value);
  if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
    throw new Error('password_reset_base_url_must_use_https');
  }
  return parsed.origin;
}

/**
 * Issue a platform-owned reset link for `email`, or `null` when there is no
 * eligible account. Only the token's hash is persisted. `takeBack` is for a
 * link nobody received: the one mailed before it works again, unless a newer
 * request or a finished reset came in between.
 */
async function issuePlatformResetUrl(
  email: string,
  baseOrigin: string,
): Promise<{ url: string; takeBack: () => Promise<void> } | null> {
  const user = await User.findOne({ email })
    .select('+passwordResetTokenHash +passwordResetExpires')
    .lean<(Record<string, unknown> & { _id: Types.ObjectId }) | null>();
  if (!user || user.isActive === false) return null;

  const fields = Object.keys(RESET_LINK_FIELDS);
  const isSet = (field: string) => user[field] !== undefined && user[field] !== null;
  const issued = createResetToken();
  await User.updateOne(
    { _id: user._id },
    {
      $set: { passwordResetTokenHash: issued.tokenHash, passwordResetExpires: issued.expiresAt },
      $unset: { passwordResetToken: 1 },
    },
    { strict: false },
  );

  return {
    url: buildResetUrl(baseOrigin, issued.token, email),
    takeBack: async () => {
      await User.updateOne(
        { _id: user._id, passwordResetTokenHash: issued.tokenHash },
        {
          $set: Object.fromEntries(fields.filter(isSet).map((field) => [field, user[field]])),
          $unset: Object.fromEntries(fields.filter((field) => !isSet(field)).map((field) => [field, 1])),
        },
        { strict: false },
      );
    },
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = await readBoundedJson<{ email?: unknown }>(request, 4_096);
    const email = normalizeEmail(body.email);
    if (!email) throw new PublicInputError('Please enter a valid email address.');

    await dbConnect();
    const rate = await enforcePublicActionLimits({
      request,
      action: 'forgot-password',
      subject: email,
      networkLimit: 12,
      subjectLimit: 4,
      windowMs: 60 * 60 * 1_000,
    });
    if (!rate.allowed) {
      return noStoreJson(
        { success: false, error: 'Too many reset requests. Please try again later.' },
        429,
        rate.retryAfterSeconds,
      );
    }

    // Fail the entire service closed before performing an account lookup, so
    // provider misconfiguration cannot become an account-enumeration oracle.
    if (!process.env.MAILGUN_API_KEY || !process.env.MAILGUN_DOMAIN) {
      throw new Error('password_reset_delivery_not_configured');
    }
    const reset = await issuePlatformResetUrl(email, configuredBaseUrl());
    // No eligible account: answer exactly as for a known one.
    if (!reset) {
      return noStoreJson({ success: true, message: GENERIC_MESSAGE }, 202);
    }

    try {
      await sendPasswordResetEmail(email, reset.url);
    } catch (error) {
      // Do not return a different shape for a known account. The wording never
      // claims delivery occurred and therefore remains truthful.
      console.error('Password reset delivery failed:', error instanceof Error ? error.name : 'unknown_error');
      await reset.takeBack();
    }

    return noStoreJson({ success: true, message: GENERIC_MESSAGE }, 202);
  } catch (error) {
    if (error instanceof PublicInputError) {
      return noStoreJson({ success: false, error: error.message }, error.status);
    }
    console.error('Password reset request unavailable:', error instanceof Error ? error.message : 'unknown_error');
    return noStoreJson(
      { success: false, error: 'Password reset is temporarily unavailable. Please try again later.' },
      503,
    );
  }
}
