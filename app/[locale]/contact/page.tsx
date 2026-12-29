import React from 'react';
import { Metadata } from 'next';
import { metadataAlternates } from '@/lib/i18n/seoAlternates';
import { pageText } from '@/lib/i18n/pageText';
import { requireRouteLocale } from '@/lib/i18n/routeLocale';
import ContactClientPage from './ContactClientPage';
import OrganizationSchema from '@/components/schema/OrganizationSchema';
import WebSiteSchema from '@/components/schema/WebSiteSchema';

// Enable ISR with 60 second revalidation for instant page loads
export const revalidate = 1800; // 30 min — storefront content; edge serves stale-while-revalidate so clicks stay instant

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  requireRouteLocale(locale);
  const text = await pageText(locale, 'contact');
  return {
    title: text.metaTitle,
    description: text.metaDescription,
    openGraph: {
      title: text.ogTitle,
      description: text.ogDescription,
      type: 'website',
      images: ['https://egypt-excursionsonline.com/about.png'],
    },
    alternates: metadataAlternates(locale, '/contact'),
  };
}

export default async function ContactPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const text = await pageText(locale, 'contact');
  return (
    <>
      <OrganizationSchema />
      <WebSiteSchema
        locale={locale}
        pageName={text.schemaTitle}
        pageDescription={text.schemaDescription}
        pageUrl="/contact"
      />
      <ContactClientPage />
    </>
  );
}
