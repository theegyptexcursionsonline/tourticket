export const locales = ['en', 'ar', 'es', 'fr', 'de'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'en';
export const rtlLocales: Locale[] = ['ar'];

export function isRTL(locale: string): boolean {
  return rtlLocales.includes(locale as Locale);
}

/** "/ar" for a page under /ar, and nothing for the default language. */
export function localePrefix(pathnameOrLocale: string | null | undefined): string {
  const language = (pathnameOrLocale ?? '').split('/').find(Boolean) ?? '';
  return language !== defaultLocale && (locales as readonly string[]).includes(language) ? `/${language}` : '';
}
