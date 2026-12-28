import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { tripMailState } from '@/lib/email/tripMailOptOut';
import { requireRouteLocale } from '@/lib/i18n/routeLocale';
import { PRIVATE_ROUTE_METADATA } from '@/lib/seo/privateRouteMetadata';
import UnsubscribeClient from './UnsubscribeClient';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ locale: string; token: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  requireRouteLocale(locale);
  const t = await getTranslations({ locale, namespace: 'unsubscribePage' });
  return { ...PRIVATE_ROUTE_METADATA, title: t('metaTitle'), referrer: 'no-referrer' };
}

export default async function UnsubscribePage({ params }: PageProps) {
  const { token } = await params;
  return <UnsubscribeClient token={token} initialState={await tripMailState(token)} />;
}
