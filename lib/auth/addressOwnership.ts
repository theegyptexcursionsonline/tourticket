/**
 * Sign-up never checks that an address belongs to the person typing it. Until
 * the address is proven (a mailed reset link, a mailed invitation, Google in the
 * app) whatever was set up on the account may be a stranger's, so the first
 * proof ends all of it. The app's service applies the same rule to Google
 * sign-ins (accountOwnership.service).
 */

/**
 * Mailed reset links of the website and of the app. Each keeps its own code but
 * both read one expiry, so they are always ended together: a new link on one
 * side would otherwise give an old one of the other side its time back.
 */
export const RESET_LINK_FIELDS = {
  passwordResetTokenHash: 1,
  passwordResetToken: 1,
  passwordResetExpires: 1,
} as const;

/** What gets somebody into an account, or was typed into it, apart from the password itself. */
const SET_UP_BEFORE_PROOF = {
  ...RESET_LINK_FIELDS,
  firebaseUid: 1,
  deviceTokens: 1,
  phone: 1,
  emergencyContact: 1,
  country: 1,
  bio: 1,
  location: 1,
  photoURL: 1,
} as const;

interface AccountLike {
  role?: string | null;
  isActive?: boolean | null;
  emailVerified?: boolean | null;
  requirePasswordChange?: boolean | null;
}

/** A customer account whose address nobody has proven. Staff were invited by mail. */
export function isUnprovenCustomer(account: AccountLike): boolean {
  return account.role === 'customer' && account.emailVerified !== true;
}

/**
 * Whether the person accepting a team invitation has to choose a password. An
 * active customer account with an unproven address does too: its password may
 * belong to whoever signed up with a colleague's address, and accepting used to
 * turn that password into a staff password.
 */
export function invitationNeedsPassword(account: AccountLike): boolean {
  return Boolean(account.requirePasswordChange || !account.isActive || isUnprovenCustomer(account));
}

/** The update parts that hand an unproven account to the person who has just proven the address. */
export function endEverythingBeforeProof(account: AccountLike) {
  if (!isUnprovenCustomer(account)) return { unset: {}, inc: {} };
  // The app's service refuses every session older than this count.
  return { unset: { ...SET_UP_BEFORE_PROOF }, inc: { tokenVersion: 1 } };
}
