import React from "react";
import { Metadata } from "next";
import { metadataAlternates } from '@/lib/i18n/seoAlternates';
import { pageText } from '@/lib/i18n/pageText';
import { requireRouteLocale } from '@/lib/i18n/routeLocale';
import {
  Award, DollarSign, Smartphone, CalendarCheck,
  Heart, Users, Compass
} from "lucide-react";
import Image from "next/image";
import { Link } from '@/i18n/routing';

// Import the reusable Header and Footer components
import Header from "@/components/Header";
import PageHero from "@/components/PageHero";
import Footer from "@/components/Footer";
import OrganizationSchema from '@/components/schema/OrganizationSchema';
import WebSiteSchema from '@/components/schema/WebSiteSchema';

// Enable ISR with 60 second revalidation for instant page loads
export const revalidate = 1800; // 30 min — storefront content; edge serves stale-while-revalidate so clicks stay instant

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  requireRouteLocale(locale);
  const text = await pageText(locale, 'about');
  return {
    title: text.metaTitle,
    description: text.metaDescription,
    openGraph: {
      title: text.ogTitle,
      description: text.ogDescription,
      type: 'website',
      images: ['https://egypt-excursionsonline.com/about.png'],
    },
    alternates: metadataAlternates(locale, '/about'),
  };
}


// =================================================================
// --- ABOUT US PAGE COMPONENT ---
// =================================================================
export default async function AboutUsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const [text, hero] = await Promise.all([pageText(locale, 'about'), pageText(locale, 'hero')]);
  return (
    <div className="bg-white text-slate-800 min-h-screen flex flex-col">
      <OrganizationSchema />
      <WebSiteSchema
        locale={locale}
        pageName={text.title}
        pageDescription={text.schemaDescription}
        pageUrl="/about"
      />
      {/* Add the DarkHero section at the top of the page */}
      <PageHero text={hero} />
      
      {/* Page Header (imported) */}
      <Header />

      {/* Main Content */}
      <main className="container mx-auto px-4 py-12 flex-grow">
        <div className="max-w-6xl mx-auto">
          {/* Hero Section */}
          <section className="text-center mb-16">
            <h1 className="text-4xl sm:text-5xl font-extrabold text-slate-900 mb-4">
              {text.title}
            </h1>
            <p className="text-lg text-slate-600 max-w-3xl mx-auto">
              {text.intro}
            </p>
          </section>

          {/* Our Story Section */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center mb-16">
            <div className="relative h-64 sm:h-80 lg:h-96 w-full rounded-lg overflow-hidden shadow-xl">
              <Image 
                src="/about.png" // Placeholder image
                alt={text.imageAlt}
                layout="fill"
                objectFit="cover"
              />
            </div>
            <div className="space-y-6">
              <h2 className="text-3xl font-bold text-slate-900">{text.storyTitle}</h2>
              <p className="text-slate-700 leading-relaxed">
                {text.story1}
              </p>
              <p className="text-slate-700 leading-relaxed">
                {text.story2}
              </p>
            </div>
          </section>

          {/* Why Book With Us Section */}
          <section className="bg-slate-100 py-12 px-6 rounded-xl mb-16">
            <h2 className="text-3xl font-bold text-center text-slate-900 mb-8">{text.whyTitle}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
              {/* Card 1 */}
              <div className="text-center p-6 rounded-lg bg-white shadow-sm hover:shadow-md transition-shadow">
                <Award size={48} className="text-red-600 mx-auto mb-4" />
                <h3 className="font-semibold text-lg text-slate-900 mb-2">{text.partnerTitle}</h3>
                <p className="text-sm text-slate-600">
                  {text.partnerText}
                </p>
              </div>
              {/* Card 2 */}
              <div className="text-center p-6 rounded-lg bg-white shadow-sm hover:shadow-md transition-shadow">
                <DollarSign size={48} className="text-red-600 mx-auto mb-4" />
                <h3 className="font-semibold text-lg text-slate-900 mb-2">{text.priceTitle}</h3>
                <p className="text-sm text-slate-600">
                  {text.priceText}
                </p>
              </div>
              {/* Card 3 */}
              <div className="text-center p-6 rounded-lg bg-white shadow-sm hover:shadow-md transition-shadow">
                <Smartphone size={48} className="text-red-600 mx-auto mb-4" />
                <h3 className="font-semibold text-lg text-slate-900 mb-2">{text.ticketTitle}</h3>
                <p className="text-sm text-slate-600">
                  {text.ticketText}
                </p>
              </div>
              {/* Card 4 */}
              <div className="text-center p-6 rounded-lg bg-white shadow-sm hover:shadow-md transition-shadow">
                <CalendarCheck size={48} className="text-red-600 mx-auto mb-4" />
                <h3 className="font-semibold text-lg text-slate-900 mb-2">{text.cancelTitle}</h3>
                <p className="text-sm text-slate-600">
                  {text.cancelText}
                </p>
              </div>
            </div>
          </section>
          
          {/* Our Values Section */}
          <section className="text-center mb-16">
            <h2 className="text-3xl font-bold text-slate-900 mb-8">{text.valuesTitle}</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="p-6 rounded-lg border border-slate-200 bg-white shadow-sm">
                <Compass size={48} className="text-slate-700 mx-auto mb-4" />
                <h3 className="font-semibold text-xl mb-2">{text.value1Title}</h3>
                <p className="text-slate-600">
                  {text.value1Text}
                </p>
              </div>
              <div className="p-6 rounded-lg border border-slate-200 bg-white shadow-sm">
                <Heart size={48} className="text-slate-700 mx-auto mb-4" />
                <h3 className="font-semibold text-xl mb-2">{text.value2Title}</h3>
                <p className="text-slate-600">
                  {text.value2Text}
                </p>
              </div>
              <div className="p-6 rounded-lg border border-slate-200 bg-white shadow-sm">
                <Users size={48} className="text-slate-700 mx-auto mb-4" />
                <h3 className="font-semibold text-xl mb-2">{text.value3Title}</h3>
                <p className="text-slate-600">
                  {text.value3Text}
                </p>
              </div>
            </div>
          </section>

          {/* CTA Section */}
          <section className="text-center bg-slate-800 text-white p-12 rounded-lg shadow-xl">
            <h2 className="text-3xl font-bold mb-4">{text.ctaTitle}</h2>
            <p className="text-lg mb-6 max-w-2xl mx-auto">
              {text.ctaText}
            </p>
            <Link href="/" className="inline-block bg-red-600 text-white px-8 py-3 rounded-full font-semibold text-lg hover:bg-red-700 transition-colors">
              {text.ctaButton}
            </Link>
          </section>

        </div>
      </main>

      {/* Page Footer (imported) */}
      <Footer />
    </div>
  );
}
