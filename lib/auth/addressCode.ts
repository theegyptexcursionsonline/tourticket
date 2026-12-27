import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * A guest who cannot open the mailbox reads this code from the signed-in
 * account to a colleague. It shows that the caller is in this very account:
 * without it, a stranger who once signed up with the guest's address would
 * receive the guest's bookings when the real guest phones us.
 *
 * Nothing is stored. The code follows from the account and the time.
 */
export const ADDRESS_CODE_MINUTES = 10;
const WINDOW_MS = ADDRESS_CODE_MINUTES * 60_000;

function codeFor(accountId: string, window: number): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not configured.');
  const digest = createHmac('sha256', secret).update(`address-code:v1:${accountId}:${window}`).digest();
  return String(digest.readUInt32BE(0) % 1_000_000).padStart(6, '0');
}

export function addressCode(accountId: string, now = Date.now()): { code: string; validUntil: Date } {
  const window = Math.floor(now / WINDOW_MS);
  // The code before it still counts, so one read out just before the change works.
  return { code: codeFor(accountId, window), validUntil: new Date((window + 1) * WINDOW_MS) };
}

export function isAddressCode(accountId: string, given: unknown, now = Date.now()): boolean {
  const digits = typeof given === 'string' ? given.replace(/\s/g, '') : '';
  if (!/^\d{6}$/.test(digits)) return false;
  const window = Math.floor(now / WINDOW_MS);
  return [window, window - 1]
    .map((at) => timingSafeEqual(Buffer.from(codeFor(accountId, at)), Buffer.from(digits)))
    .includes(true);
}
