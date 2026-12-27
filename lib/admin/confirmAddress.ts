/** How a colleague made sure that the caller is the guest. The page and the address read the same list. */
export const IDENTITY_CHECKS = {
  booking_details: 'They gave the reference, trip and date of a booking',
  called_back: 'We called back on the phone number of a booking',
  document: 'They showed an identity document with the name on a booking',
} as const;

export type IdentityCheck = keyof typeof IDENTITY_CHECKS;

export const REASON_MIN = 10;
export const REASON_MAX = 300;

export function isIdentityCheck(value: unknown): value is IdentityCheck {
  return typeof value === 'string' && Object.hasOwn(IDENTITY_CHECKS, value);
}
