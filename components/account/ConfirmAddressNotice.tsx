'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { MailCheck } from 'lucide-react';
import { Link } from '@/i18n/routing';

/**
 * Shown to every account whose address is not confirmed. It says neither that a
 * booking is waiting nor how many: the account may belong to somebody who typed
 * another person's address.
 *
 * The button mails the ordinary password link. A link that only "confirms"
 * would hand the bookings to such a stranger when the real owner clicks it;
 * this one makes the reader choose the password, which ends every other sign-in.
 */
export default function ConfirmAddressNotice({ email }: { email: string }) {
  const t = useTranslations('account');
  const locale = useLocale();
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');

  const [code, setCode] = useState<string | null | 'loading' | 'failed'>(null);

  // For a guest who cannot open the mailbox: read out to our team, who check the person as well.
  const showCode = async () => {
    setCode('loading');
    try {
      const response = await fetch('/api/user/address-code', { cache: 'no-store' });
      const result = await response.json();
      setCode(response.ok && result.addressCode ? result.addressCode : 'failed');
    } catch {
      setCode('failed');
    }
  };

  const send = async () => {
    setState('sending');
    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, locale }),
      });
      setState(response.ok ? 'sent' : 'failed');
    } catch {
      setState('failed');
    }
  };

  return (
    <section aria-label={t('confirmAddress.title')} data-testid="confirm-address" className="mb-6 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div className="flex min-w-0 items-start gap-3">
        <MailCheck size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-blue-600" />
        <div className="min-w-0">
          <p className="font-semibold text-slate-900">{t('confirmAddress.title')}</p>
          <p role="status" className="mt-1 break-words text-sm text-slate-600">
            {state === 'sent' ? t('confirmAddress.sent', { email }) : state === 'failed' ? t('confirmAddress.failed') : t('confirmAddress.how')}
          </p>
          {code === null || code === 'loading' ? (
            <button type="button" onClick={showCode} disabled={code === 'loading'} className="mt-1 min-h-[44px] text-start text-sm font-medium text-blue-700 underline underline-offset-2 disabled:opacity-60">
              {t('confirmAddress.noMailbox')}
            </button>
          ) : (
            <div role="status" className="mt-3 text-sm text-slate-600">
              {code === 'failed' ? t('confirmAddress.codeFailed') : (
                <>
                  <p>{t('confirmAddress.readCode')}</p>
                  <p dir="ltr" data-testid="address-code" className="my-1 text-2xl font-bold tabular-nums tracking-widest text-slate-900 rtl:text-right">{code.slice(0, 3)} {code.slice(3)}</p>
                </>
              )}
              <div className="flex flex-wrap gap-x-5">
                {/* A new tab, so the code stays on the screen. */}
                <Link href="/contact" target="_blank" className="inline-flex min-h-[44px] items-center font-medium text-blue-700 underline underline-offset-2">{t('confirmAddress.contactTeam')}</Link>
                <button type="button" onClick={showCode} className="min-h-[44px] font-medium text-blue-700 underline underline-offset-2">{t('confirmAddress.newCode')}</button>
              </div>
            </div>
          )}
        </div>
      </div>
      {state !== 'sent' && (
        <button type="button" onClick={send} disabled={state === 'sending'} className="min-h-[44px] shrink-0 rounded-full bg-blue-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60">
          {t(state === 'sending' ? 'confirmAddress.sending' : 'confirmAddress.send')}
        </button>
      )}
    </section>
  );
}
