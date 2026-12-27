'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { IDENTITY_CHECKS, REASON_MAX, REASON_MIN, type IdentityCheck } from '@/lib/admin/confirmAddress';

type Counts = { shownNow: number; willAppear: number };

const bookings = (count: number) => `${count} ${count === 1 ? 'booking' : 'bookings'}`;

/**
 * For a guest who cannot open the mailbox. Confirming shows them every booking
 * made with the address, so the number comes first and nothing is preselected.
 */
export default function ConfirmAddressDialog({ userId, name, email, headers, onClose, onConfirmed }: {
  userId: string;
  name: string;
  email: string;
  headers: HeadersInit;
  onClose: () => void;
  onConfirmed: (message: string) => void;
}) {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [check, setCheck] = useState<IdentityCheck | null>(null);
  const [guestCode, setGuestCode] = useState('');
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const [sending, setSending] = useState(false);
  // State updates too late to stop the second press of a double press.
  const sent = useRef(false);
  const dialog = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const requestHeaders = useRef(headers);
  const ids = useId();
  const url = `/api/admin/users/${userId}/confirm-address`;

  const load = useCallback(async () => {
    setCounts(null);
    try {
      const response = await fetch(url, { headers: requestHeaders.current, cache: 'no-store' });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) throw new Error(result?.error || 'The bookings could not be counted.');
      setCounts(result);
    } catch (error) {
      setProblem((error as Error).message);
    }
  }, [url]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    opener.current = document.activeElement;
    dialog.current?.focus();
    return () => {
      window.clearTimeout(timer);
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, [load]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !sent.current) onClose();
      if (event.key !== 'Tab' || !dialog.current) return;
      const stops = [...dialog.current.querySelectorAll<HTMLElement>('input, textarea, button')].filter((stop) => !(stop as HTMLButtonElement).disabled);
      const [first, last] = [stops[0], stops[stops.length - 1]];
      if (event.shiftKey ? document.activeElement === first || document.activeElement === dialog.current : document.activeElement === last) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const digits = guestCode.replace(/\D/g, '');
  const ready = Boolean(counts && check && digits.length === 6 && reason.trim().length >= REASON_MIN && !sending);

  const submit = async () => {
    if (!ready || sent.current) return;
    sent.current = true;
    setSending(true);
    setProblem('');
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { ...requestHeaders.current, 'Content-Type': 'application/json' },
        body: JSON.stringify({ check, guestCode: digits, reason: reason.trim(), expectedToAppear: counts?.willAppear }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        setProblem(result?.error || 'The address could not be confirmed.');
        if (result?.code === 'COUNT_CHANGED') await load();
        return;
      }
      onConfirmed(result.message);
    } catch {
      setProblem('No answer from the server. Refresh the page to see whether the address was confirmed before trying again.');
    } finally {
      sent.current = false;
      setSending(false);
    }
  };

  const field = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:ring-2 focus:ring-blue-500';

  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto">
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="fixed inset-0 bg-black/50" onClick={() => !sending && onClose()} />
        <div
          ref={dialog}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${ids}-title`}
          tabIndex={-1}
          className="relative w-full max-w-lg rounded-2xl bg-white p-5 text-left shadow-xl outline-none sm:p-6"
        >
          <h3 id={`${ids}-title`} className="text-lg font-semibold text-slate-900">Confirm this guest’s address</h3>
          <p className="mt-1 break-words text-sm text-slate-600">{name}, {email}</p>
          <p className="mt-2 text-sm text-slate-600">Only for a guest who cannot open this mailbox. Everyone else uses the link under My Bookings.</p>

          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" aria-live="polite">
            {counts ? (
              <>
                <p className="font-semibold">
                  {counts.willAppear === 0 ? 'No earlier booking is hidden.' : `${bookings(counts.willAppear)} will become visible in this account.`}
                </p>
                <p className="mt-0.5">It shows {bookings(counts.shownNow)} now. Tour site bookings are counted too.</p>
              </>
            ) : <span className="block h-9 w-56 max-w-full animate-pulse rounded bg-amber-200" />}
          </div>

          <label htmlFor={`${ids}-code`} className="mt-4 block text-sm font-medium text-slate-700">Code the guest reads out</label>
          <input
            id={`${ids}-code`}
            inputMode="numeric"
            autoComplete="off"
            maxLength={7}
            value={guestCode}
            onChange={(event) => setGuestCode(event.target.value.replace(/[^\d ]/g, ''))}
            disabled={sending}
            aria-describedby={`${ids}-code-help`}
            className={`${field} max-w-40 text-lg tabular-nums tracking-widest`}
          />
          <p id={`${ids}-code-help`} className="mt-1 text-sm text-slate-600">They sign in, open My Bookings and press “I can’t open this mailbox”.</p>

          <fieldset className="mt-4" disabled={sending}>
            <legend className="text-sm font-medium text-slate-700">How did you check the person?</legend>
            {(Object.entries(IDENTITY_CHECKS) as [IdentityCheck, string][]).map(([value, words]) => (
              <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-slate-800">
                <input type="radio" name={`${ids}-check`} value={value} checked={check === value} onChange={() => setCheck(value)} className="h-4 w-4 flex-shrink-0" />
                {words}
              </label>
            ))}
          </fieldset>

          <label htmlFor={`${ids}-reason`} className="mt-3 block text-sm font-medium text-slate-700">Reason (kept in the audit log)</label>
          <textarea
            id={`${ids}-reason`}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
            maxLength={REASON_MAX}
            disabled={sending}
            aria-describedby={`${ids}-reason-help`}
            className={field}
          />
          <p id={`${ids}-reason-help`} className="mt-1 text-sm text-slate-600">At least {REASON_MIN} characters. No card, passport or phone numbers.</p>

          {problem && (
            <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {problem}
              {!counts && (
                <button type="button" onClick={() => { setProblem(''); void load(); }} className="ms-2 font-semibold underline">Try again</button>
              )}
            </div>
          )}

          <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row">
            <button type="button" onClick={onClose} disabled={sending} className="min-h-11 flex-1 rounded-full bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200 disabled:opacity-50">
              Not now
            </button>
            <button type="button" onClick={submit} disabled={!ready} className="min-h-11 flex-1 rounded-full bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
              {sending ? 'Confirming…' : 'Confirm address'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
