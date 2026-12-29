import { getTranslations } from 'next-intl/server';

/** The tab title of an address that has no page, in the visitor's language. */
export async function notFoundTitle(locale: string): Promise<string> {
  const t = await getTranslations({ locale, namespace: 'notFoundPage' });
  return t('title');
}
