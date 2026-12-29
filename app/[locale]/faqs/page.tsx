import { Metadata } from 'next';
import FAQsClientPage from './FAQsClientPage';
import WebSiteSchema from '@/components/schema/WebSiteSchema';
import { metadataAlternates } from '@/lib/i18n/seoAlternates';
import { pageText } from '@/lib/i18n/pageText';
import { requireRouteLocale } from '@/lib/i18n/routeLocale';

export const revalidate = 1800; // 30 min — storefront content; edge serves stale-while-revalidate so clicks stay instant

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  requireRouteLocale(locale);
  const text = await pageText(locale, 'faqs');
  return {
    title: text.metaTitle,
    description: text.metaDescription,
    openGraph: {
      title: text.ogTitle,
      description: text.ogDescription,
      type: 'website',
    },
    alternates: metadataAlternates(locale, '/faqs'),
  };
}

export default async function FAQsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const [text, hero] = await Promise.all([pageText(locale, 'faqs'), pageText(locale, 'hero')]);
  return (
    <>
      <WebSiteSchema locale={locale} pageName={text.title} pageDescription={text.intro} pageUrl="/faqs" />
      <FAQsClientPage text={text} hero={hero} />
    </>
  );
}
