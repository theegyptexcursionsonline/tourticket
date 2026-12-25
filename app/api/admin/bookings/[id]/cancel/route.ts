import { withAdminAudit } from '@/lib/admin/adminAudit';
import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import { requireAdminAuth } from '@/lib/auth/adminAuth';
import { getServerStripe } from '@/lib/stripe/server';
import { BookingRefundError, previewStaffCancellation, requestBookingRefund } from '@/lib/bookings/refunds';
import { sendBookingRefundNotification } from '@/lib/bookings/refundNotifications';

/** The amounts staff choose between before cancelling. Changes nothing. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAdminAuth(request, { permissions: ['manageBookings'] });
    if (auth instanceof NextResponse) return auth;
    await dbConnect();
    const { id } = await params;
    return NextResponse.json(
      { success: true, ...await previewStaffCancellation(id, getServerStripe) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (error instanceof BookingRefundError) {
      return NextResponse.json({ success: false, code: error.code, error: error.message }, { status: error.status });
    }
    console.error('Cancellation preview error:', error);
    return NextResponse.json({ success: false, error: 'Failed to work out the refund.' }, { status: 500 });
  }
}

async function POSTHandler(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAdminAuth(request, { permissions: ['manageBookings'] });
    if (auth instanceof NextResponse) return auth;
    await dbConnect();
    const { id } = await params;
    const body = (await request.json().catch(() => null) || {}) as {
      cancelledBy?: unknown; reason?: unknown; expectedAmount?: unknown;
    };
    // Who cancels decides the refund, so it is never assumed: a page opened
    // before this was asked must be refreshed rather than guessed for.
    if (body.cancelledBy !== 'company' && body.cancelledBy !== 'customer') {
      return NextResponse.json({ success: false, code: 'CANCELLED_BY_REQUIRED', error: 'Say who is cancelling: us or the customer. Refresh the page if you do not see the choice.' }, { status: 422 });
    }
    if (typeof body.reason !== 'string' || !body.reason.trim()) {
      return NextResponse.json({ success: false, code: 'CANCELLATION_REASON_REQUIRED', error: 'Write the reason for the cancellation.' }, { status: 422 });
    }
    const company = body.cancelledBy === 'company';
    if (company && (typeof body.expectedAmount !== 'number' || !Number.isFinite(body.expectedAmount) || body.expectedAmount < 0)) {
      return NextResponse.json({ success: false, code: 'REFUND_AMOUNT_NOT_REVIEWED', error: 'Review the refund amount before cancelling.' }, { status: 422 });
    }
    const result = await requestBookingRefund({
      bookingId: id,
      kind: company ? 'company_cancel' : 'admin_cancel',
      actor: `admin:${auth.userId}`,
      reason: body.reason,
      expectedAmount: company ? Number(body.expectedAmount) : undefined,
      requestKey: request.headers.get('idempotency-key') || undefined,
    }, getServerStripe);

    // "Nothing silent": report whether the customer AND operator notifications went out.
    let notificationSent: boolean | undefined;
    let operatorNotificationSent: boolean | undefined;
    if (result.newlyFinalized) {
      const outcome = await sendBookingRefundNotification(id).catch((error) => {
        console.error('Admin cancellation completed but notification failed.', error);
        return null;
      });
      notificationSent = outcome ? outcome.customer !== 'failed' : false;
      operatorNotificationSent = outcome ? outcome.operator !== 'failed' : false;
    }
    const pending = result.state === 'pending';
    return NextResponse.json({
      success: !pending,
      notificationSent,
      operatorNotificationSent,
      code: pending ? 'REFUND_PENDING' : undefined,
      message: pending
        ? 'Stripe is processing the refund. The booking status has not been changed yet.'
        : result.state === 'manual_required'
          ? company
            ? 'Booking cancelled. It was not paid by card on the site, so return the full payment to the customer by hand.'
            : 'Booking cancelled; the original non-Stripe payment requires manual refund review.'
          : 'Booking cancellation completed successfully.',
      bookingStatus: result.status,
      refundStatus: result.state,
      cancelledBy: body.cancelledBy,
      refundAmount: result.actualRefundAmount,
      refundPreviousAmount: result.previousRefundAmount,
      refundRequestedAmount: result.requestedAmount,
      refundPercentage: result.refundPercentage,
      providerRefundId: result.providerRefundId,
      replayed: result.replayed,
    }, { status: pending ? 202 : 200 });
  } catch (error) {
    if (error instanceof BookingRefundError) {
      return NextResponse.json({ success: false, code: error.code, error: error.message }, { status: error.status });
    }
    console.error('Admin cancellation error:', error);
    return NextResponse.json({ success: false, error: 'Failed to cancel booking safely.' }, { status: 500 });
  }
}

export const POST = withAdminAudit(POSTHandler);
