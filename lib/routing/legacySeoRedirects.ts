// Permanent redirects for a small, exact set of old public addresses that
// search engines still request. Each entry maps one retired address to the
// page that replaced it, in the same language. Anything not listed here keeps
// its normal answer: a guessed or removed address stays a 404, and a visitor's
// language is never chosen for them.

import { defaultLocale, locales } from '@/i18n/config';

/** The sitemap of the previous site; the current one lives at /sitemap.xml. */
export const LEGACY_SITEMAP_PATH = '/page-sitemap.xml';
export const CANONICAL_SITEMAP_PATH = '/sitemap.xml';

// Pages that were renamed. Keys and values are locale-less paths.
// A future page published at one of these keys would be shadowed, so add only
// addresses the old site really served.
//
// Each entry is one old address and the one page that is the same subject
// today, checked on the live page. A page that merely resembles an old one
// (another tour of the same place, a category) does not belong here.
const RENAMED_PAGES: Readonly<Record<string, string>> = {
  '/about-us': '/about',
  // Attraction pages whose address was shortened; same attraction, same city.
  '/hurghada-attractions/careless-reef-hurghada': '/hurghada-attractions/careless-reef',
  // The round Greek Orthodox church of St George in Coptic Cairo.
  '/cairo-attractions/church-of-st-george-greek-orthodox-in-coptic-cairo': '/cairo-attractions/church-of-st-george',
};

const isLocale = (segment: string | undefined): boolean =>
  Boolean(segment) && (locales as readonly string[]).includes(segment as string);

const withLocale = (locale: string | undefined, path: string): string =>
  locale && locale !== defaultLocale ? `/${locale}${path === '/' ? '' : path}` : path;

/**
 * The address a retired public path now lives at, or null when the path is not
 * one of the known retired shapes.
 *
 * - `/page-sitemap.xml` → `/sitemap.xml`
 * - a language prefix written twice in a row (`/es/es/x`) → the same page once
 *   (`/es/x`). Two different prefixes (`/ar/fr/x`) name two languages, so the
 *   intended one is unknown and the path is left alone.
 * - a renamed page, in the language the request asked for.
 */
export function legacySeoRedirectPath(pathname: string): string | null {
  if (pathname === LEGACY_SITEMAP_PATH) return CANONICAL_SITEMAP_PATH;

  const segments = pathname.split('/').filter(Boolean);
  const first = segments[0];

  if (isLocale(first) && segments[1] === first) {
    let rest = segments.slice(1);
    while (rest[0] === first) rest = rest.slice(1);
    // A second, different language after the repeat is still ambiguous.
    if (isLocale(rest[0])) return null;
    return withLocale(first, `/${rest.join('/')}`);
  }

  const locale = isLocale(first) ? first : undefined;
  const localeLess = `/${(locale ? segments.slice(1) : segments).join('/')}`;
  const renamed = RENAMED_PAGES[localeLess];
  return renamed ? withLocale(locale, renamed) : null;
}
