import type { Types } from 'mongoose';
import Booking from '@/lib/models/Booking';
import { MailDeliveryError } from '@/lib/mailgun';

export type CheckoutNotificationChannel = 'customer' | 'operator';
export type CheckoutNotificationResult = 'sent' | 'failed' | 'already_handled';

const FIELDS = {
  customer: {
    sent: 'confirmationSentAt',
    claimed: 'confirmationClaimedAt',
    failed: 'confirmationEmailFailedAt',
    reason: 'confirmationEmailFailureCode',
  },
  operator: {
    sent: 'operatorNotificationSentAt',
    claimed: 'operatorNotificationClaimedAt',
    failed: 'operatorNotificationFailedAt',
    reason: 'operatorNotificationFailureCode',
  },
} as const;

/** Shown to staff on the booking when the send was cut off before its outcome was known. */
export const SEND_NOT_CONFIRMED = 'The mail may or may not have gone out. Ask the recipient before sending it again.';

/** Stopped before the provider, or refused by it: nothing went out, so a later event may try again. */
const nothingWentOut = (error: unknown) => !(error instanceof MailDeliveryError && error.outcomeUnknown);

/**
 * Sends one mail about a payment's bookings at most once.
 *
 * The payment event is repeated by the provider whenever our answer is late or lost, and a
 * worker can stop after the mail left and before that was written down. So the right to send
 * is written first, on one booking of the payment, and only its holder sends. A send whose
 * outcome is unknown is never repeated by itself: it stays marked on the booking for staff,
 * who have a resend button.
 */
async function sendOnce(
  channel: CheckoutNotificationChannel,
  bookingIds: Types.ObjectId[],
  send: () => Promise<void>,
): Promise<CheckoutNotificationResult> {
  const field = FIELDS[channel];
  const [anchor] = bookingIds.map(String).sort();
  const all = { _id: { $in: bookingIds } };

  try {
    const claim = await Booking.updateOne(
      { _id: anchor, [field.sent]: null, [field.claimed]: null },
      { $set: { [field.claimed]: new Date() } },
    );
    if (claim.modifiedCount !== 1) return 'already_handled';
    await Booking.updateMany(all, { $set: { [field.failed]: new Date(), [field.reason]: SEND_NOT_CONFIRMED } });
  } catch (error) {
    console.error(`[Webhook] Could not claim the ${channel} notification; nothing was sent:`, error);
    return 'failed';
  }

  try {
    await send();
  } catch (error) {
    console.error(`[Webhook] Failed to send ${channel} notification:`, error);
    const reason = (error instanceof Error ? error.message : 'unknown_error').slice(0, 200);
    await Booking.updateMany(all, {
      $set: { [field.failed]: new Date(), [field.reason]: reason },
      ...(nothingWentOut(error) ? { $unset: { [field.claimed]: 1 } } : {}),
    }).catch((persistError) => {
      console.error(`[Webhook] Could not record ${channel}-notification failure:`, persistError);
    });
    return 'failed';
  }

  await Booking.updateMany(all, {
    $set: { [field.sent]: new Date() },
    $unset: { [field.claimed]: 1, [field.failed]: 1, [field.reason]: 1 },
  }).catch((persistError) => {
    // The claim stays, so the mail is not sent again.
    console.error(`[Webhook] The ${channel} notification was sent but could not be recorded:`, persistError);
  });
  return 'sent';
}

/**
 * Delivers customer and operator notifications independently.
 *
 * An operator-email outage must never turn a successfully delivered customer
 * voucher into a customer failure or prevent its sent marker from being saved.
 */
export async function deliverCheckoutNotifications({ bookingIds, sendCustomer, sendOperator }: {
  bookingIds: Types.ObjectId[];
  sendCustomer: () => Promise<void>;
  /** Left out where the checkout itself has already told the team. */
  sendOperator?: () => Promise<void>;
}): Promise<{ customer: CheckoutNotificationResult; operator: CheckoutNotificationResult }> {
  const customer = await sendOnce('customer', bookingIds, sendCustomer);
  const operator = sendOperator ? await sendOnce('operator', bookingIds, sendOperator) : 'already_handled';
  return { customer, operator };
}
