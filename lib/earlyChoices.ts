import { locales, defaultLocale } from '@/i18n/config';

/**
 * Language and currency choices made before the page's own code has arrived.
 *
 * The menu buttons are on screen seconds before React can answer them on a slow
 * phone. Until then they open the plain menu in components/shared/EarlyChoices.tsx,
 * which the browser opens by itself, and the small script below keeps the choice.
 *
 * The same script covers a second gap: a language choice is a navigation, and a link
 * clicked while it is under way used to win and open the page in the old language.
 */
export const EARLY_MENU_ID = { currency: 'early-currency-menu', language: 'early-language-menu' } as const;
export type EarlyMenu = keyof typeof EARLY_MENU_ID;

export const EARLY_CURRENCY_EVENT = 'eeo:early-currency';
/** Asks the page to open a link in the language under way. Unanswered, the browser opens it. */
export const OPEN_IN_LANGUAGE_EVENT = 'eeo:open-in-language';
export type OpenInLanguage = { href: string; locale: string };

/** Browsers without popovers: the tap is remembered and the menu opens once the page is ready. */
export function takeEarlyMenuTap(): EarlyMenu | null {
  const root = document.documentElement;
  const tapped = root.dataset.earlyMenu;
  delete root.dataset.earlyMenu;
  return tapped === 'currency' || tapped === 'language' ? tapped : null;
}

/** From here until the chosen page arrives, links open in the chosen language. */
export function markLanguageUnderway(code: string) {
  document.documentElement.dataset.languageUnderway = code;
}

export function languageArrived(locale: string) {
  const root = document.documentElement;
  if (root.dataset.languageUnderway === locale) delete root.dataset.languageUnderway;
}

/** The menu buttons show a currency kept early until React shows it itself. */
export function earlyCurrencyShown() {
  const root = document.documentElement;
  delete root.dataset.earlyCurrency;
  root.style.removeProperty('--early-currency');
}

function earlyChoices(
  codes: string[],
  defaultCode: string,
  currencyEvent: string,
  openEvent: string,
) {
  const root = document.documentElement;
  const closest = (event: Event, selector: string) => {
    const target = event.target as Element | null;
    return target && target.closest ? target.closest(selector) : null;
  };

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) delete root.dataset.languageUnderway;
  });

  document.addEventListener('click', (event) => {
    const menuButton = closest(event, '[data-early-menu]');
    if (menuButton) {
      if (menuButton.hasAttribute('popovertarget') && !('popover' in HTMLElement.prototype)) {
        root.dataset.earlyMenu = menuButton.getAttribute('data-early-menu') || '';
      }
      return;
    }

    const currencyButton = closest(event, '[data-early-currency]');
    if (currencyButton) {
      const saved = currencyButton.getAttribute('data-early-currency') || '';
      const currency = JSON.parse(saved);
      try {
        localStorage.setItem('selectedCurrency', saved);
      } catch {
        // Storage is blocked: the choice still counts for this page through the event below.
      }
      root.dataset.earlyCurrency = currency.code;
      root.style.setProperty('--early-currency', JSON.stringify(currency.symbol + ' ' + currency.code));
      window.dispatchEvent(new CustomEvent(currencyEvent, { detail: currency }));
      return;
    }

    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const languageLink = closest(event, '[data-early-language-code]');
    if (languageLink) {
      root.dataset.languageUnderway = languageLink.getAttribute('data-early-language-code') || '';
      return;
    }

    const underway = root.dataset.languageUnderway;
    if (!underway) return;
    const link = closest(event, 'a[href]') as HTMLAnchorElement | null;
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    if ((link.getAttribute('href') || '').charAt(0) === '#') return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin) return;
    const parts = url.pathname.split('/');
    // Files, the staff area and the service routes have no language in their address.
    if (/^(api|admin|_next)$/.test(parts[1]) || /\.[a-z0-9]+$/i.test(url.pathname)) return;
    if (codes.indexOf(parts[1]) >= 0) parts.splice(1, 1);
    const path = parts.join('/') || '/';
    const prefix = underway === defaultCode ? '' : '/' + underway;
    event.preventDefault();
    event.stopPropagation();
    const rest = url.search + url.hash;
    // The page's own router drops the navigation under way for this one. A plain address change
    // could itself be overtaken by it, so that is only for a page that is not ready yet.
    const detail = { href: path + rest, locale: underway };
    if (!window.dispatchEvent(new CustomEvent(openEvent, { detail, cancelable: true }))) return;
    location.assign((prefix && path === '/' ? prefix : prefix + path) + rest);
  }, true);
}

/** Runs in the page's head, before anything can be tapped. */
export function earlyChoicesScript(): string {
  const args = [[...locales], defaultLocale, EARLY_CURRENCY_EVENT, OPEN_IN_LANGUAGE_EVENT]
    .map((value) => JSON.stringify(value))
    .join(',');
  return `(${earlyChoices.toString()})(${args});`;
}
