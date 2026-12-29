/**
 * @jest-environment jsdom
 *
 * 27 Dec 2026 (#3300): the language and currency buttons are on screen seconds before the page's
 * code on a slow phone. A tap in that gap was ignored for good, and a link clicked right after
 * choosing Arabic opened the English page.
 */
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

jest.unmock('@/contexts/SettingsContext');
jest.unmock('@/hooks/useSettings');
const replace = jest.fn();
const push = jest.fn();
const router = { replace, push };
let locale = 'en';
jest.mock('next-intl', () => ({ useLocale: () => locale, useTranslations: () => (key: string) => key }));
jest.mock('@/i18n/routing', () => ({
  routing: { locales: ['en', 'ar', 'es', 'fr', 'de'], defaultLocale: 'en' },
  usePathname: () => '/tours',
  useRouter: () => router,
}));

import CurrencyLanguageSwitcher from '@/components/shared/CurrencyLanguageSwitcher';
import EarlyChoices from '@/components/shared/EarlyChoices';
import { SettingsProvider } from '@/contexts/SettingsContext';
import { earlyChoicesScript } from '@/lib/earlyChoices';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const page = () => (
  <SettingsProvider initialLocale={locale}>
    <CurrencyLanguageSwitcher variant="header" />
    <EarlyChoices />
  </SettingsProvider>
);
const html = document.documentElement;
const assign = jest.fn();
let host: HTMLDivElement;
let root: Root | null = null;

// jsdom cannot navigate, so the script gets its own `location`; everything else is as in the page.
const startScript = () => new Function('location', earlyChoicesScript())({ href: 'http://localhost/tours', origin: 'http://localhost', assign });
const button = (menu: string) => host.querySelector<HTMLButtonElement>(`[data-early-menu="${menu}"]`)!;
const hydrate = async () => { await act(async () => { root = hydrateRoot(host, page()); }); };
const clickLink = (href: string, init: MouseEventInit = {}, attributes: Record<string, string> = {}) => {
  const link = document.createElement('a');
  link.setAttribute('href', href);
  Object.entries(attributes).forEach(([name, value]) => link.setAttribute(name, value));
  document.body.appendChild(link);
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
  // Stands in for the router: it sees the click only when the script lets it pass.
  link.addEventListener('click', (passed) => passed.preventDefault());
  link.dispatchEvent(event);
  link.remove();
};

beforeAll(startScript);
beforeEach(() => {
  locale = 'en';
  localStorage.clear();
  jest.clearAllMocks();
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ rates: { USD: 1.1, EUR: 1 } }) }) as unknown as typeof fetch;
  host = document.createElement('div');
  document.body.appendChild(host);
  host.innerHTML = renderToString(page());
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  host.remove();
  html.removeAttribute('style');
  ['earlyCurrency', 'earlyMenu', 'languageUnderway'].forEach((key) => delete html.dataset[key]);
});

describe('before the page is ready', () => {
  it('both buttons open a menu that is already in the page', () => {
    for (const menu of ['currency', 'language']) {
      const target = button(menu).getAttribute('popovertarget')!;
      expect(host.querySelector(`#${target}[popover]`)).not.toBeNull();
    }
  });

  it('the script and the menus are there before the page itself, also behind Cloudflare', () => {
    const layout = readFileSync('app/[locale]/layout.tsx', 'utf8');
    // Without this mark Cloudflare runs the script only after the page has loaded (seen live 27 Dec).
    expect(layout).toMatch(/<script id="early-choices" data-cfasync="false"/);
    expect(layout).toMatch(/id="storefront-theme-bootstrap"\s+data-cfasync="false"/);
    expect(layout.indexOf('<EarlyChoices />')).toBeGreaterThan(-1);
    expect(layout.indexOf('<EarlyChoices />')).toBeLessThan(layout.indexOf('                    {children}'));
  });

  it('the languages are plain links to the same page', () => {
    const links = [...host.querySelectorAll('#early-language-menu a')].map((link) => link.getAttribute('href'));
    expect(links).toEqual(['/tours', '/ar/tours', '/es/tours', '/fr/tours', '/de/tours']);
  });

  it('a link clicked after a language is chosen opens in that language', () => {
    host.querySelector('#early-language-menu')!.addEventListener('click', (event) => event.preventDefault());
    host.querySelector<HTMLElement>('[data-early-language-code="ar"]')!.click();
    clickLink('/contact?from=menu#map');
    expect(assign).toHaveBeenLastCalledWith('/ar/contact?from=menu#map');
    clickLink('/');
    expect(assign).toHaveBeenLastCalledWith('/ar');
    html.dataset.languageUnderway = 'en';
    clickLink('/ar/contact');
    expect(assign).toHaveBeenLastCalledWith('/contact');
  });

  it('a currency is kept at once and is the chosen one when the page is ready', async () => {
    host.querySelector<HTMLButtonElement>('[data-early-currency*=EUR]')!.click();
    expect(JSON.parse(localStorage.getItem('selectedCurrency')!)).toMatchObject({ code: 'EUR', symbol: '€' });
    expect(html.style.getPropertyValue('--early-currency')).toBe('"€ EUR"');
    await hydrate();
    expect(button('currency').textContent).toContain('EUR');
    expect(html.dataset.earlyCurrency).toBeUndefined();
  });

  it('a currency counts for the visit when storage is blocked', async () => {
    const blocked = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    host.querySelector<HTMLButtonElement>('[data-early-currency*=GBP]')!.click();
    await hydrate();
    expect(button('currency').textContent).toContain('GBP');
    blocked.mockRestore();
  });

  it('a browser without popovers opens the menu as soon as the page is ready', async () => {
    button('language').click();
    expect(html.dataset.earlyMenu).toBe('language');
    await hydrate();
    expect(host.textContent).toContain('Deutsch');
    expect(html.dataset.earlyMenu).toBeUndefined();
  });
});

describe('when the page is ready', () => {
  it('the plain menus are gone and the buttons open the full one', async () => {
    await hydrate();
    expect(host.querySelector('[popover]')).toBeNull();
    expect(button('language').hasAttribute('popovertarget')).toBe(false);
    await act(async () => button('language').click());
    expect(host.querySelector('input[placeholder="Search languages..."]')).not.toBeNull();
    expect(html.dataset.earlyMenu).toBeUndefined();
  });

  const choose = async (name: string) => {
    await act(async () => button('language').click());
    await act(async () => [...host.querySelectorAll('button')].find((entry) => entry.textContent!.includes(name))!.click());
  };

  it('a link clicked right after choosing Arabic opens the Arabic page', async () => {
    await hydrate();
    await choose('العربية');
    expect(replace).toHaveBeenCalledWith('/tours', { locale: 'ar' });
    clickLink('/contact?from=menu#map');
    expect(push).toHaveBeenLastCalledWith('/contact?from=menu#map', { locale: 'ar' });
    clickLink('/de/contact');
    expect(push).toHaveBeenLastCalledWith('/contact', { locale: 'ar' });
    expect(assign).not.toHaveBeenCalled();
  });

  it('choosing English on an Arabic page works the same way', async () => {
    locale = 'ar';
    host.innerHTML = renderToString(page());
    await hydrate();
    await choose('English');
    clickLink('/ar/contact');
    expect(push).toHaveBeenLastCalledWith('/contact', { locale: 'en' });
    clickLink('/ar');
    expect(push).toHaveBeenLastCalledWith('/', { locale: 'en' });
  });

  it('leaves other clicks alone', async () => {
    clickLink('/contact');
    await hydrate();
    await choose('English');
    clickLink('/contact');
    html.dataset.languageUnderway = 'ar';
    clickLink('/contact', { ctrlKey: true });
    clickLink('/contact', {}, { target: '_blank' });
    clickLink('https://example.com/contact');
    clickLink('mailto:someone@example.com');
    clickLink('#top');
    clickLink('/api/voucher');
    clickLink('/admin/tours');
    clickLink('/files/guide.pdf');
    expect(assign).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('stops once the chosen page is there', async () => {
    html.dataset.languageUnderway = 'ar';
    locale = 'ar';
    host.innerHTML = renderToString(page());
    await hydrate();
    expect(html.dataset.languageUnderway).toBeUndefined();
  });
});
