'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CANCELLATION_POLICY_SHORT } from '@/lib/bookings/cancellationPolicy';

type Choice = { error: string } | {
  error?: undefined;
  amount: number;
  method: 'card' | 'manual' | 'none';
  paid?: number;
  alreadyRefunded?: number;
  percentage?: number;
};

type Preview = { inProgress: boolean; company: Choice; customer: Choice };

export type CancellationResult = {
  message?: string;
  refundStatus?: string;
  notificationSent?: boolean;
  operatorNotificationSent?: boolean;
};

/**
 * Who is cancelling decides the refund, so nothing is chosen for staff, and the
 * amount shown is the amount the server will send or refuse.
 */
export default function CancelBookingDialog({ bookingId, currencySymbol, headers, onClose, onCancelled }: {
  bookingId: string;
  currencySymbol: string;
  headers: HeadersInit;
  onClose: () => void;
  onCancelled: (result: CancellationResult) => void | Promise<void>;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [by, setBy] = useState<'company' | 'customer' | null>(null);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const [sending, setSending] = useState(false);
  // State updates too late to stop the second press of a double press.
  const sent = useRef(false);
  const dialog = useRef<HTMLDivElement>(null);
  const requestHeaders = useRef(headers);
  const ids = useId();

  const load = useCallback(async () => {
    setPreview(null);
    try {
      const response = await fetch(`/api/admin/bookings/${bookingId}/cancel`, { headers: requestHeaders.current, cache: 'no-store' });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) throw new Error(result?.error || 'The refund could not be worked out.');
      setPreview(result);
    } catch (error) {
      setProblem((error as Error).message);
    }
  }, [bookingId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    dialog.current?.focus();
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !sent.current) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const money = (value: number) => `${currencySymbol}${value.toFixed(2)}`;
  const chosen = by && preview ? preview[by] : null;
  const amount = chosen && chosen.error === undefined ? chosen.amount : null;
  const ready = amount !== null && reason.trim().length > 0 && !sending;

  const submit = async () => {
    if (!ready || sent.current) return;
    sent.current = true;
    setSending(true);
    setProblem('');
    try {
      const response = await fetch(`/api/admin/bookings/${bookingId}/cancel`, {
        method: 'POST',
        headers: requestHeaders.current,
        body: JSON.stringify({ cancelledBy: by, reason: reason.trim(), expectedAmount: amount }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        setProblem(result?.error || 'The booking could not be cancelled.');
        if (result?.code === 'REFUND_AMOUNT_CHANGED') await load();
        return;
      }
      await onCancelled(result || {});
    } catch {
      setProblem('No answer from the server. Refresh the page to see whether the booking was cancelled before trying again.');
    } finally {
      sent.current = false;
      setSending(false);
    }
  };

  const how = (choice: Choice) => {
    if (choice.error !== undefined) return choice.error;
    if (choice.method === 'manual') return 'Not paid by card on the site: return it to the customer by hand.';
    if (choice.method === 'card') return 'Goes back to the card the customer paid with.';
    return choice.percentage === undefined
      ? choice.alreadyRefunded ? 'Everything they paid was already returned.' : 'No payment was received, so there is nothing to return.'
      : 'Too close to departure for a refund on the published scale.';
  };

  const option = (value: 'company' | 'customer', title: string, rule: string) => {
    const choice = preview?.[value];
    return (
      <label className={`block rounded-xl border-2 p-4 ${by === value ? 'border-blue-600 bg-blue-50' : 'border-slate-200 bg-white'} ${choice?.error === undefined ? 'cursor-pointer' : 'opacity-70'}`}>
        <span className="flex items-start gap-3">
          <input
            type="radio"
            name={`${ids}-by`}
            value={value}
            checked={by === value}
            disabled={sending || !choice || choice.error !== undefined}
            onChange={() => { setBy(value); setProblem(''); }}
            className="mt-1 h-4 w-4 flex-shrink-0"
          />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-semibold text-slate-900">{title}</span>
              {choice && choice.error === undefined && (
                <span className="text-lg font-bold tabular-nums text-slate-900">{money(choice.amount)}</span>
              )}
            </span>
            <span className="mt-0.5 block text-sm text-slate-600">{rule}</span>
            {choice
              ? <span className={`mt-1 block text-sm ${choice.error === undefined ? 'text-slate-600' : 'font-medium text-red-700'}`}>{how(choice)}</span>
              : !problem && <span className="mt-2 block h-4 w-40 animate-pulse rounded bg-slate-200" />}
            {choice && choice.error === undefined && Boolean(choice.alreadyRefunded) && choice.amount > 0 && (
              <span className="mt-1 block text-sm text-slate-600">
                Paid {money(choice.paid || 0)}, already returned {money(choice.alreadyRefunded || 0)}.
              </span>
            )}
          </span>
        </span>
      </label>
    );
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto">
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="fixed inset-0 bg-black/50" onClick={() => !sending && onClose()} />
        <div
          ref={dialog}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${ids}-title`}
          tabIndex={-1}
          className="relative w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl outline-none sm:p-6"
        >
          <h3 id={`${ids}-title`} className="text-lg font-semibold text-slate-900">Cancel this booking</h3>
          <p className="mt-1 text-sm text-slate-600">Who is cancelling? It decides what the customer gets back.</p>

          <div className="mt-4 space-y-3" role="radiogroup" aria-labelledby={`${ids}-title`}>
            {option('company', 'We or the operator', 'The customer gets back everything they paid, whatever the notice.')}
            {option('customer', 'The customer asked', `Published scale: ${CANCELLATION_POLICY_SHORT}`)}
          </div>

          <label htmlFor={`${ids}-reason`} className="mt-4 block text-sm font-medium text-slate-700">
            Reason (the customer will see this)
          </label>
          <textarea
            id={`${ids}-reason`}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
            maxLength={500}
            disabled={sending}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:ring-2 focus:ring-blue-500"
          />

          {problem && (
            <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              {problem}
              {!preview && (
                <button type="button" onClick={() => { setProblem(''); void load(); }} className="ms-2 font-semibold underline">Try again</button>
              )}
            </div>
          )}

          <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row">
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              className="min-h-11 flex-1 rounded-full bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200 disabled:opacity-50"
            >
              Keep booking
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!ready}
              className="min-h-11 flex-1 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {sending
                ? 'Cancelling…'
                : amount === null
                  ? 'Cancel booking'
                  : amount > 0
                    ? chosen?.error === undefined && chosen?.method === 'manual'
                      ? `Cancel, ${money(amount)} to return`
                      : `Cancel and refund ${money(amount)}`
                    : 'Cancel without a refund'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
