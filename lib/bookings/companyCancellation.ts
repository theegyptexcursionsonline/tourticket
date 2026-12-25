import type Stripe from 'stripe';
import { roundMoney } from '@/lib/checkout/cartTotals';
import { BookingRefundError } from '@/lib/bookings/refundError';

/**
 * What a customer gets back when the company, or its operator, cancels:
 * everything they paid, fees included, whatever the notice. The customer's own
 * cancellation keeps the published scale in cancellationPolicy.ts.
 */
export const COMPANY_CANCELLATION_VERSION = 'eeo-company-cancellation-v1';

/** Shares of one card payment are rounded per booking, so they can differ from it by a few cents. */
const ROUNDING_MINOR = 5;

export type CompanyRefundQuote = {
  paid: number;
  alreadyRefunded: number;
  /** What goes back now: paid minus what already went back. */
  amount: number;
  method: 'card' | 'manual' | 'none';
};

type PaidBooking = {
  _id: unknown;
  status: string;
  totalPrice: number;
  currency?: string;
  paymentId?: string;
  paymentMethod?: string;
  paymentStatus?: string;
  amountPaid?: number;
  refundState?: string;
  refundAmount?: number;
  refundPreviousAmount?: number;
};

const minor = (value: unknown) => Math.round(roundMoney(Number(value) || 0) * 100);

/** Money recorded as received outside the card provider. */
export function recordedOfflinePayment(booking: PaidBooking): number {
  const total = roundMoney(Math.max(0, Number(booking.totalPrice) || 0));
  const paid = roundMoney(Math.max(0, Number(booking.amountPaid) || 0));
  if (paid > 0) return paid;
  if (booking.paymentStatus === 'paid') return total;
  if (booking.paymentStatus) return 0;
  // Bookings from before payments were recorded: staff confirmed cash and bank
  // bookings only once the money was in, so a person has to look at those.
  return ['cash', 'bank'].includes(String(booking.paymentMethod || '').toLowerCase())
    && booking.status === 'Confirmed' ? total : 0;
}

/** Money that already went back to the customer, as this booking records it. */
export function settledRefund(booking: PaidBooking): number {
  if (booking.refundState === 'succeeded') return roundMoney(Number(booking.refundAmount) || 0);
  return roundMoney(Number(booking.refundPreviousAmount) || 0);
}

function quote(paidMinor: number, refundedMinor: number, method: 'card' | 'manual', capMinor = Infinity): CompanyRefundQuote {
  const amount = Math.max(0, Math.min(paidMinor - refundedMinor, capMinor));
  return {
    paid: paidMinor / 100,
    alreadyRefunded: refundedMinor / 100,
    amount: amount / 100,
    method: amount > 0 ? method : 'none',
  };
}

export function offlineCompanyRefund(booking: PaidBooking): CompanyRefundQuote {
  return quote(minor(recordedOfflinePayment(booking)), minor(settledRefund(booking)), 'manual');
}

/**
 * The card provider, not our own row, says how much was received and how much
 * already went back: refunds made in its dashboard may be missing from the row.
 * Read only. Throws instead of guessing when the money cannot be tied to this
 * booking, so nobody is refunded more than they paid.
 */
export async function cardCompanyRefund(
  booking: PaidBooking,
  otherBookingsOnPayment: number,
  stripe: Stripe,
): Promise<CompanyRefundQuote> {
  const paymentId = String(booking.paymentId);
  const intent = await stripe.paymentIntents.retrieve(paymentId, { expand: ['latest_charge'] });
  if (intent.id !== paymentId
    || intent.currency.toUpperCase() !== String(booking.currency || 'USD').toUpperCase()) {
    throw new BookingRefundError(409, 'PAYMENT_BINDING_INVALID', 'The original card payment does not match this booking.');
  }
  if (intent.status === 'canceled') return quote(0, 0, 'card');
  if (intent.status !== 'succeeded') {
    throw new BookingRefundError(409, 'PAYMENT_NOT_SETTLED', 'The card payment for this booking has not finished yet. Try again shortly.');
  }

  const listed = await stripe.refunds.list({ payment_intent: paymentId, limit: 100 });
  if (listed.has_more) {
    throw new BookingRefundError(409, 'REFUND_NEEDS_REVIEW', 'This payment has too many refunds to work out automatically.');
  }
  const refunds = listed.data.filter((refund) => refund.status !== 'failed' && refund.status !== 'canceled');
  const sum = (rows: Stripe.Refund[]) => rows.reduce((total, refund) => total + Number(refund.amount || 0), 0);
  const received = Number(intent.amount_received ?? intent.amount);
  const recorded = minor(Number(booking.amountPaid) > 0 ? booking.amountPaid : booking.totalPrice);
  const refundedOnPayment = sum(refunds);

  if (otherBookingsOnPayment === 0) {
    if (received - recorded > ROUNDING_MINOR) {
      throw new BookingRefundError(409, 'PAYMENT_AMOUNT_MISMATCH', 'The card was charged more than this booking records. Check the payment before cancelling.');
    }
    return quote(received, refundedOnPayment, 'card');
  }

  // One payment, several bookings: a refund that names no booking could belong to any of them.
  if (refunds.some((refund) => !refund.metadata?.booking_id)) {
    throw new BookingRefundError(409, 'REFUND_NEEDS_REVIEW', 'A refund was made on this shared payment without naming its booking. Check the payment before cancelling.');
  }
  const own = sum(refunds.filter((refund) => refund.metadata?.booking_id === String(booking._id)));
  return quote(Math.min(recorded, received), Math.max(own, minor(settledRefund(booking))), 'card', received - refundedOnPayment);
}
