/**
 * A signed token proves a sign-in happened. It must stop working when the
 * password behind it changes or the account is switched off, not days later
 * when it expires. `sessionsValidFrom` on the account is that cut-off.
 */
export function sessionsValidFromNow(now: number = Date.now()): Date {
  // Tokens carry whole seconds. Rounding down keeps the replacement session,
  // issued in the same second as the change, valid.
  return new Date(Math.floor(now / 1000) * 1000);
}

export function sessionPredatesCutoff(
  issuedAtSeconds: unknown,
  sessionsValidFrom: Date | string | null | undefined,
): boolean {
  if (!sessionsValidFrom) return false;
  const cutoff = new Date(sessionsValidFrom).getTime();
  if (!Number.isFinite(cutoff)) return false;
  return typeof issuedAtSeconds !== 'number' || issuedAtSeconds * 1000 < cutoff;
}
