'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import StripePaymentForm, { type StripePaymentFormProps } from '@/components/StripePaymentForm';
import { checkoutErrorMessage } from '@/lib/checkout/visitorErrors';
import { isPaymentExperience, type PaymentExperience } from '@/lib/checkout/paymentExperience';

type ConfiguredStripePaymentFormProps = StripePaymentFormProps & {
  onExperienceResolved?: (experience: PaymentExperience | null) => void;
};

export default function ConfiguredStripePaymentForm({
  onExperienceResolved,
  ...props
}: ConfiguredStripePaymentFormProps) {
  const t = useTranslations('checkoutPayment');
  const locale = useLocale();
  const [experience, setExperience] = useState<PaymentExperience | null>(null);
  const [error, setError] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);

  const loadConfiguration = useCallback(async (signal: AbortSignal) => {
    setError('');
    setExperience(null);
    try {
      const response = await fetch('/api/checkout/config', { cache: 'no-store', signal });
      const payload = await response.json() as {
        success?: boolean;
        paymentExperience?: unknown;
        message?: string;
      };
      if (!response.ok || !isPaymentExperience(payload.paymentExperience)) {
        throw new Error(checkoutErrorMessage({ payload, locale, t, fallback: t('configFailed') }));
      }
      setExperience(payload.paymentExperience);
    } catch (loadError) {
      if (signal.aborted) return;
      // Our own wording above is kept; a browser's network error text is not
      // something to show a customer.
      setError(loadError instanceof Error && !(loadError instanceof TypeError || loadError instanceof SyntaxError)
        ? loadError.message
        : t('configFailed'));
    }
  // The words are fixed for the page's language; the translator's identity is not a reason to reload.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale]);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => void loadConfiguration(controller.signal));
    return () => controller.abort();
  }, [loadConfiguration, retryNonce]);

  useEffect(() => {
    onExperienceResolved?.(experience);
  }, [experience, onExperienceResolved]);

  if (error) {
    return (
      <div role="alert" className="rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 shrink-0 text-red-600" size={22} />
          <div>
            <p className="font-extrabold text-slate-950">{t('configUnavailable')}</p>
            <p className="mt-1 text-sm leading-6 text-slate-600">{error}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setRetryNonce((value) => value + 1)}
          className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 text-sm font-bold text-white"
        >
          <RefreshCw size={16} /> {t('tryAgain')}
        </button>
      </div>
    );
  }

  if (!experience) {
    return (
      <div className="flex min-h-40 items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 shadow-sm" aria-live="polite">
        <div className="text-center">
          <Loader2 className="mx-auto animate-spin text-red-600" size={28} />
          <p className="mt-3 text-sm font-semibold text-slate-700">{t('loadingOptions')}</p>
        </div>
      </div>
    );
  }

  return <StripePaymentForm {...props} experience={experience} />;
}
