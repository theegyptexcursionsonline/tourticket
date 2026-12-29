'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';

/** Pauses before each look: two minutes in all, dense at first, because the answer usually takes a second or two. */
export const CONFIRMATION_LOOKS_MS = [1500, 2000, 3000, 4000, 5000, 8000, 10000, 15000, 20000, 25000, 30000];

/**
 * A received payment is not a confirmed booking until the durable checkout agrees.
 *
 * That answer waits for the payment provider's own message, so the first one after a card
 * payment is always "not yet". The page therefore looks again by itself; until 29 Dec 2026 a
 * guest who had paid stayed here until they found the button, which on a phone was above the
 * part of the page they were looking at.
 */
export default function PaymentReconciliationNotice({ checking, onRetry }: {
  checking: boolean;
  /** `quiet`: asked by the page, not by the guest, so a failed look is not announced. */
  onRetry: (quiet: boolean) => void;
}) {
  const t = useTranslations('checkoutPayment');
  const box = useRef<HTMLDivElement>(null);
  const retry = useRef(onRetry);
  const looks = useRef(0);
  useEffect(() => { retry.current = onRetry; }, [onRetry]);

  useEffect(() => { box.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); }, []);

  useEffect(() => {
    if (checking || looks.current >= CONFIRMATION_LOOKS_MS.length) return;
    const timer = window.setTimeout(() => {
      looks.current += 1;
      retry.current(true);
    }, CONFIRMATION_LOOKS_MS[looks.current]);
    return () => window.clearTimeout(timer);
  }, [checking]);

  return <div ref={box} role="status" className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
    <p>{t('receivedNotice')}</p>
    <button type="button" disabled={checking} onClick={() => onRetry(false)} className="mt-3 rounded-lg border border-amber-300 px-4 py-2 font-semibold disabled:opacity-50">
      {checking ? t('checkingConfirmation') : t('checkConfirmation')}
    </button>
  </div>;
}
