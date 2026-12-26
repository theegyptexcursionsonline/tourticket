import User, { type IUser } from '@/lib/models/user';

/**
 * Whose account a booking belongs to when it was made with an address instead of
 * a sign-in: a payment the card provider confirms late, or a booking staff enter
 * for a caller. Sign-up does not prove an address, so the account with that
 * address may be a stranger's.
 *
 * The booking stays linked to it: mails, guide lists and the admin take the
 * contact from there. But it waits (`awaitingAddressProof`) until the address is
 * proven, and until then the account does not see it. The guest has the
 * reference and the ticket link in the confirmation mail.
 */

type Account = Pick<IUser, '_id' | 'role' | 'emailVerified'> & { password?: string; firebaseUid?: string };

export interface VisibleBookings {
  user: string;
  bookedAs?: 'signed_in';
  awaitingAddressProof?: { $ne: true };
}

export interface AddressOwner {
  user: IUser;
  /** This very account was signed in when the booking was paid. */
  signedIn: boolean;
  /** Spread into the new booking. Empty when the account may see it at once. */
  marks: { awaitingAddressProof?: true; bookedForName?: string };
}

/** Somebody can sign in to this customer account, and nobody has proven its address. */
function mayBeAStrangers(account: Account): boolean {
  return account.role === 'customer'
    && account.emailVerified !== true
    // A profile from an earlier guest booking has no way in without proof.
    && Boolean(account.password || account.firebaseUid);
}

export async function ownerByAddress(input: {
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  country?: string | null;
  /** The account that was signed in when the booking was paid, when known. */
  signedInAccountId?: string | null;
}): Promise<AddressOwner | null> {
  const email = input.email.trim().toLowerCase();
  const find = () => User.findOne({ email }).select('+password +firebaseUid');

  let user = await find();
  if (!user) {
    try {
      user = await User.create({
        firstName: input.firstName,
        lastName: input.lastName,
        email,
        phone: input.phone || undefined,
        country: input.country || undefined,
        role: 'customer',
        permissions: [],
        isGuestProfile: true,
      });
    } catch (error: unknown) {
      if ((error as { code?: string | number }).code !== 11000) throw error;
      user = await find();
    }
  }
  if (!user) return null;

  const signedIn = String(user._id) === String(input.signedInAccountId || '');
  const waits = mayBeAStrangers(user as unknown as Account) && !signedIn;
  return {
    user: user as IUser,
    signedIn,
    marks: waits
      ? { awaitingAddressProof: true, bookedForName: `${input.firstName} ${input.lastName}`.trim().slice(0, 160) }
      : {},
  };
}

/**
 * The bookings an account may see and act on. While its address is unproven,
 * only those recorded as made while signed in to it. A booking from before
 * `bookedAs` was recorded waits too: nothing shows who made it. The team, the
 * mails and the reference are not affected, and no booking is changed.
 *
 * `SHOW_UNRECORDED_BOOKINGS=true` undoes that part alone: bookings marked as
 * waiting stay hidden. The app's service and the tour sites follow the same rule.
 */
export function bookingsVisibleTo(
  account: { _id: unknown; emailVerified?: boolean | null },
): VisibleBookings {
  return {
    user: String(account._id),
    // Read each time, so proving the address brings them in at once.
    ...(account.emailVerified === true ? {} : {
      ...(process.env.SHOW_UNRECORDED_BOOKINGS === 'true' ? {} : { bookedAs: 'signed_in' as const }),
      awaitingAddressProof: { $ne: true as const },
    }),
  };
}

/** The name of the person travelling: a stranger's account name must not reach the guide or a mail. */
export function bookingGuestName(
  booking: { bookedForName?: string | null },
  user: { firstName?: string; lastName?: string; name?: string } | null | undefined,
): string {
  return booking.bookedForName?.trim()
    || [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim()
    || user?.name
    || '';
}
