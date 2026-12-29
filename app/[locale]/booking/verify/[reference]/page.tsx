import type { Metadata } from 'next';
import { PRIVATE_ROUTE_METADATA } from '@/lib/seo/privateRouteMetadata';
import { pageText } from '@/lib/i18n/pageText';
import BookingCheckClient from './BookingCheckClient';

interface Props {
  params: Promise<{ locale: string; reference: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const text = await pageText((await params).locale, 'check');
  return { ...PRIVATE_ROUTE_METADATA, title: `${text.reference} | Egypt Excursions Online` };
}

/** What the code on a ticket opens. */
export default async function BookingVerificationPage({ params }: Props) {
  const { locale, reference } = await params;
  let typed = reference;
  try { typed = decodeURIComponent(reference); } catch { /* not a valid escape: check it as it is */ }
  return <BookingCheckClient reference={typed} text={await pageText(locale, 'check')} />;
}
