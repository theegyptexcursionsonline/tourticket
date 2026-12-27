import { NextRequest, NextResponse } from 'next/server';
import { addressCode } from '@/lib/auth/addressCode';
import { authenticateCustomerSession } from '@/lib/auth/customerSession';

export const dynamic = 'force-dynamic';

/** The code a guest without access to the mailbox reads to our team (lib/auth/addressCode). */
export async function GET(request: NextRequest) {
  const headers = { 'Cache-Control': 'no-store' };
  const authentication = await authenticateCustomerSession(request);
  if (!authentication.success) {
    return NextResponse.json({ success: false, error: authentication.error }, { status: authentication.statusCode, headers });
  }
  if (authentication.user.emailVerified === true) {
    return NextResponse.json({ success: false, code: 'ALREADY_CONFIRMED', error: 'This address is already confirmed.' }, { status: 409, headers });
  }
  const { code, validUntil } = addressCode(String(authentication.user._id));
  return NextResponse.json({ success: true, addressCode: code, validUntil }, { headers });
}
