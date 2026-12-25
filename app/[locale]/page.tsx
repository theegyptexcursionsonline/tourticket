// app/[locale]/page.tsx
// Using ISR (Incremental Static Regeneration) with 60-second revalidation
// Benefits: Lightning-fast page loads + Fresh content every 60 seconds
// The page is statically generated and cached, then revalidated in the background

import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import HomePageServer from './HomePageServer';
import { metadataAlternates, openGraphLocale } from '@/lib/i18n/seoAlternates';
import { requireRouteLocale } from '@/lib/i18n/routeLocale';

// The browser tab and search results named the home page in English on every
// language site. The brand name stays as it is.
const HOME_META = {
  en: {
    title: 'Egypt Excursions Online - Tours, Activities & Experiences',
    description: 'Discover Egypt\'s wonders with unforgettable tours and experiences. From Pyramids to Nile cruises, book your adventure today.',
  },
  ar: {
    title: 'Egypt Excursions Online - جولات وأنشطة وتجارب في مصر',
    description: 'اكتشف عجائب مصر مع جولات وتجارب لا تُنسى، من الأهرامات إلى رحلات النيل. احجز رحلتك اليوم.',
  },
  de: {
    title: 'Egypt Excursions Online - Touren, Aktivitäten & Erlebnisse in Ägypten',
    description: 'Entdecken Sie die Wunder Ägyptens mit unvergesslichen Touren und Erlebnissen, von den Pyramiden bis zur Nilkreuzfahrt. Buchen Sie noch heute.',
  },
  fr: {
    title: 'Egypt Excursions Online - Excursions, activités et expériences en Égypte',
    description: 'Découvrez les merveilles de l’Égypte avec des excursions et expériences inoubliables, des pyramides aux croisières sur le Nil. Réservez dès aujourd’hui.',
  },
  es: {
    title: 'Egypt Excursions Online - Tours, actividades y experiencias en Egipto',
    description: 'Descubre las maravillas de Egipto con tours y experiencias inolvidables, de las pirámides a los cruceros por el Nilo. Reserva hoy.',
  },
} as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  // Probes such as /wp-good.php reach here with a fake locale: answer 404, not a server error.
  requireRouteLocale(locale);
  return {
    ...(HOME_META[locale.slice(0, 2) as keyof typeof HOME_META] ?? HOME_META.en),
    alternates: metadataAlternates(locale, '/'),
    openGraph: { locale: openGraphLocale(locale) },
  };
}

// Ensure Next.js picks up the ISR config for the homepage route.
export const revalidate = 1800; // 30 min — storefront content; edge serves stale-while-revalidate so clicks stay instant

export default async function LocalePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return <HomePageServer />;
}
