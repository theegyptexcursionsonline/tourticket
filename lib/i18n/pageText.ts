import type en from '@/content/pages/en.json';
import { defaultLocale, locales, type Locale } from '@/i18n/config';

/**
 * The words of the long pages (about, careers, questions, Egypt, tools, ...), one file per
 * language in content/pages. They are read on the server by the page that shows them:
 * messages/*.json goes to the browser on every page and would make all of them heavier.
 */
export type PageTexts = typeof en;

const files: Record<Locale, () => Promise<{ default: unknown }>> = {
  en: () => import('@/content/pages/en.json'),
  ar: () => import('@/content/pages/ar.json'),
  es: () => import('@/content/pages/es.json'),
  fr: () => import('@/content/pages/fr.json'),
  de: () => import('@/content/pages/de.json'),
};

export async function pageText<K extends keyof PageTexts>(locale: string, page: K): Promise<PageTexts[K]> {
  const language = (locales as readonly string[]).includes(locale) ? locale as Locale : defaultLocale;
  // __tests__/page-texts.test.ts holds every language to the same shape as English.
  return ((await files[language]()).default as PageTexts)[page];
}
