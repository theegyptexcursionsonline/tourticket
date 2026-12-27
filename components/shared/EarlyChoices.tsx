'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from '@/i18n/routing';
import { localePrefix } from '@/i18n/config';
import { useSettings } from '@/hooks/useSettings';
import { currencies, languages } from '@/utils/localization';
import { EARLY_MENU_ID, OPEN_IN_LANGUAGE_EVENT, type OpenInLanguage } from '@/lib/earlyChoices';

const menuClasses =
  'hidden [&:popover-open]:flex fixed inset-x-0 top-0 bottom-auto mx-auto mt-24 w-[calc(100%-2rem)] max-w-6xl max-h-[80vh] flex-col overflow-hidden rounded-lg border-0 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-black/70';
const choiceClasses = 'block w-full rounded-lg p-4 text-left rtl:text-right';
const chosen = 'bg-red-500 text-white';
const other = 'bg-slate-100 text-slate-800 hover:bg-slate-200';
const gridClasses = 'grid grid-cols-1 gap-4 overflow-y-auto p-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4';

/**
 * The currency and language menus as the server sends them. They open without any code
 * (see lib/earlyChoices.ts) and leave the page once it is ready, unless one is open then:
 * that one stays until the visitor has chosen or closed it.
 */
export default function EarlyChoices() {
  const { selectedCurrency, t } = useSettings();
  const pathname = usePathname();
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [needed, setNeeded] = useState(true);

  useEffect(() => {
    // An older browser knows neither popovers nor this selector, and would throw on it.
    const open = 'popover' in HTMLElement.prototype && box.current?.querySelector(':popover-open');
    if (!open) {
      setNeeded(false);
      return;
    }
    const onToggle = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') setNeeded(false);
    };
    open.addEventListener('toggle', onToggle);
    return () => open.removeEventListener('toggle', onToggle);
  }, []);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const { href, locale } = (event as CustomEvent<OpenInLanguage>).detail;
      event.preventDefault();
      router.push(href, { locale });
    };
    window.addEventListener(OPEN_IN_LANGUAGE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_IN_LANGUAGE_EVENT, onOpen);
  }, [router]);

  if (!needed) return null;

  return (
    <div ref={box}>
      <div id={EARLY_MENU_ID.currency} popover="auto" role="dialog" aria-label={t('currency.title')} className={menuClasses}>
        <p className="border-b bg-slate-50 p-6 text-2xl font-bold text-slate-800">{t('currency.title')}</p>
        <div className={gridClasses}>
          {currencies.map((currency) => {
            const { code, name, symbol } = currency;
            return (
            <button
              key={code}
              type="button"
              data-early-currency={JSON.stringify(currency)}
              popoverTarget={EARLY_MENU_ID.currency}
              popoverTargetAction="hide"
              className={`${choiceClasses} ${code === selectedCurrency.code ? chosen : other}`}
            >
              <span className="block font-bold">{symbol} {code}</span>
              <span className="block text-sm">{name}</span>
            </button>
            );
          })}
        </div>
      </div>
      <div id={EARLY_MENU_ID.language} popover="auto" role="dialog" aria-label={t('language.title')} className={menuClasses}>
        <p className="border-b bg-slate-50 p-6 text-2xl font-bold text-slate-800">{t('language.title')}</p>
        <div className={gridClasses}>
          {languages.map(({ code, name, nativeName }) => (
            <a
              key={code}
              href={`${localePrefix(code)}${pathname === '/' ? '' : pathname}` || '/'}
              rel="nofollow"
              data-early-language-code={code}
              className={`${choiceClasses} ${other}`}
            >
              <span className="block font-bold">{name}</span>
              <span className="block text-sm" lang={code}>{nativeName}</span>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
