import type { Metadata } from "next";
import { Inter, Almarai } from "next/font/google";
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { isRTL } from '@/i18n/config';
import { SettingsProvider } from "@/contexts/SettingsContext";
import { CartProvider } from "@/contexts/CartContext";
import { AuthProvider } from "@/contexts/AuthContext";
import { WishlistProvider } from "@/contexts/WishlistContext";
import { NavDataProvider } from "@/contexts/NavDataContext";
import { withoutTranslations } from "@/lib/content/storefrontTourPayload";
import CartSidebar from "@/components/CartSidebar";
import WishlistSidebar from "@/components/WishlistSidebar";
import { pageText } from '@/lib/i18n/pageText';
import AppToaster from '@/components/ui/AppToaster';
import dbConnect from "@/lib/dbConnect";
import { unstable_noStore as noStore } from 'next/cache';
import Destination from "@/lib/models/Destination";
import Category from "@/lib/models/Category";
import Tour from "@/lib/models/Tour";
import { localizeEntityFields } from "@/lib/i18n/contentLocalization";
import { selectLocalizedTaxonomyEntries } from "@/lib/i18n/localizedCollections";
import { DEFAULT_TENANT_FILTER } from "@/lib/tenant/defaultTenantFilter";
import type { Category as CategoryData, Destination as DestinationData } from '@/types';
import GoogleTagManager from './GoogleTagManager';
import EEOSearchConcierge from '@/components/EEOSearchConcierge';
import EEOVoiceConcierge from '@/components/EEOVoiceConcierge';
import { StorefrontThemeProvider } from '@/contexts/StorefrontThemeContext';
import { STOREFRONT_THEME_BOOTSTRAP } from '@/lib/storefrontTheme';
import { filterVisibleTaxonomyEntries } from '@/lib/utils/taxonomy';
import EarlyChoices from '@/components/shared/EarlyChoices';
import { earlyChoicesScript } from '@/lib/earlyChoices';
import { mobileAppStores } from '@/lib/config/mobileApp';

const inter = Inter({ subsets: ["latin"], variable: '--font-inter' });
const almarai = Almarai({
  subsets: ["arabic"],
  weight: ['400', '700', '800'],
  variable: '--font-almarai'
});

const BASE_URL = process.env.NEXT_PUBLIC_BASE_URL || 'https://egypt-excursionsonline.com';

const APP_STORE_ID = mobileAppStores().appStoreId;

const ROOT_METADATA: Metadata = {
  title: "Egypt Excursions Online - Unforgettable Experiences",
  description:
    "Discover and book unforgettable tours, day trips, and excursions across Egypt. Explore Hurghada, Cairo, Luxor, Sharm El Sheikh and more with Egypt Excursions Online.",
  openGraph: {
    type: 'website',
    siteName: 'Egypt Excursions Online',
    title: 'Egypt Excursions Online - Tours & Day Trips in Egypt',
    description: 'Book the best tours, day trips, and excursions across Egypt. Explore Hurghada, Cairo, Luxor, Sharm El Sheikh and more.',
    images: [`${BASE_URL}/hero3.jpg`],
    locale: 'en',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Egypt Excursions Online - Tours & Day Trips in Egypt',
    description: 'Book the best tours, day trips, and excursions across Egypt.',
    images: [`${BASE_URL}/hero3.jpg`],
  },
  // Safari draws (and lets visitors dismiss) its own app banner once the App Store listing exists.
  ...(APP_STORE_ID ? { itunes: { appId: APP_STORE_ID } } : {}),
};

// This layout wraps public and private routes. Keep route-specific canonical
// and hreflang metadata out of it so login/checkout/user pages cannot inherit
// the homepage URL. The actual homepage owns its alternates in page.tsx.
// A page without a title of its own (the way back from the card page, a ticket check) still
// shows one in the visitor's language.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (locale === routing.defaultLocale) return ROOT_METADATA;
  const text = await pageText(locale, 'site');
  return { ...ROOT_METADATA, title: text.title, description: text.description };
}

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

// Module-level nav-data cache. During `next build` the LocaleLayout runs for
// every single static page (272× on tourticket) — without a cache, every page
// re-hits MongoDB twice, which cumulatively pushed individual page renders
// past Next.js's 60s SSG budget and timed out the Netlify build. The cache
// below drops each worker process from 272 DB round-trips to 1 per locale/TTL
// window, which is all we need during a build and still safe at runtime.
type NavCache = { destinations: DestinationData[]; categories: CategoryData[] };
type LocaleNavCache = Record<string, NavCache | undefined>;
let _navDataCache: LocaleNavCache = {};
let _navDataCacheExpiry = 0;
const NAV_DATA_TTL_MS = 60_000;

async function getNavData(locale: string): Promise<NavCache> {
  const now = Date.now();
  const cached = _navDataCache[locale];
  if (cached && now < _navDataCacheExpiry) {
    return cached;
  }

  try {
    await dbConnect();
    // Plain `.find().lean()` (cheap and index-friendly) followed by a JS-side
    // locale-aware dedupe. The old code used a `$group` aggregation to collapse
    // duplicate category clusters live in the DB, but that pipeline was orders
    // of magnitude slower than doing the selection in Node and had to run once
    // per SSG page. We still keep the "menu never shows duplicate or wrong-
    // language items" guarantee while staying cheap during build/runtime.
    const [destinations, categories, destinationCounts, categoryCounts] = await Promise.all([
      Destination.find({ isPublished: true, featured: true, archivedAt: null, ...DEFAULT_TENANT_FILTER })
        .select('_id name slug image description country featured urlType parentPage archivedAt translations')
        .sort({ tourCount: -1, name: 1 })
        .lean(),
      Category.find({ isPublished: true, featured: true, archivedAt: null, ...DEFAULT_TENANT_FILTER })
        .select('_id name slug icon heroImage description order urlType parentPage archivedAt translations')
        .sort({ order: 1, name: 1 })
        .lean(),
      Tour.aggregate<{ _id: unknown; tourCount: number }>([
        { $match: { isPublished: true, archivedAt: null, ...DEFAULT_TENANT_FILTER } },
        { $group: { _id: '$destination', tourCount: { $sum: 1 } } },
      ]),
      Tour.aggregate<{ _id: unknown; tourCount: number }>([
        { $match: { isPublished: true, archivedAt: null, ...DEFAULT_TENANT_FILTER } },
        { $unwind: '$category' },
        { $group: { _id: '$category', tourCount: { $sum: 1 } } },
      ]),
    ]);

    const destinationCountById = new Map(destinationCounts.map((row) => [String(row._id), row.tourCount]));
    const categoryCountById = new Map(categoryCounts.map((row) => [String(row._id), row.tourCount]));
    const visibleDestinations = filterVisibleTaxonomyEntries(
      destinations.map((destination) => ({
        ...destination,
        tourCount: destinationCountById.get(String(destination._id)) || 0,
      })),
      { requireTours: true },
    );
    const visibleCategories = filterVisibleTaxonomyEntries(
      categories.map((category) => ({
        ...category,
        tourCount: categoryCountById.get(String(category._id)) || 0,
      })),
      { requireTours: true },
    );

    // Every page ships this menu data to the browser through NavDataProvider.
    // Send it already localized: the every-language `translations` map was
    // ~0.6 MB on every page and no header/footer component reads it (#2591).
    const result: NavCache = {
      destinations: selectLocalizedTaxonomyEntries(
        JSON.parse(JSON.stringify(visibleDestinations)) as Record<string, unknown>[],
        locale,
        ['name', 'description', 'country', 'metaTitle', 'metaDescription']
      ).map((destination: Record<string, unknown>) =>
        withoutTranslations(
          localizeEntityFields(destination, locale, ['name', 'description', 'country', 'metaTitle', 'metaDescription']),
        )
      ) as unknown as DestinationData[],
      categories: selectLocalizedTaxonomyEntries(
        JSON.parse(JSON.stringify(visibleCategories)) as Record<string, unknown>[],
        locale,
        ['name', 'description', 'longDescription', 'metaTitle', 'metaDescription', 'highlights', 'features']
      ).map((category: Record<string, unknown>) =>
        withoutTranslations(
          localizeEntityFields(category, locale, [
            'name',
            'description',
            'longDescription',
            'metaTitle',
            'metaDescription',
            'highlights',
            'features',
          ]),
        )
      ) as unknown as CategoryData[],
    };

    _navDataCache = { [locale]: result };
    _navDataCacheExpiry = now + NAV_DATA_TTL_MS;
    return result;
  } catch (error) {
    console.error('Failed to fetch nav data in layout:', error);
    // The last menu this server had, if any.
    if (cached) return cached;
    if (process.env.MONGODB_URI) {
      // A build that cannot read the menu must stop, not publish.
      if (process.env.NEXT_PHASE === 'phase-production-build') throw error;
      // A page made for this one visitor (a checkout, say) is still better with an empty menu
      // than not at all, but no such page may be kept: noStore() refuses that, and the last
      // good page stays.
      noStore();
    }
    return { destinations: [], categories: [] };
  }
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;

  if (!routing.locales.includes(locale as (typeof routing.locales)[number])) {
    notFound();
  }

  // Enable static rendering for this locale (required for ISR/revalidate)
  setRequestLocale(locale);

  const messages = await getMessages();
  const { destinations, categories } = await getNavData(locale);

  const dir = isRTL(locale) ? 'rtl' : 'ltr';
  const fontClass = isRTL(locale) ? 'font-arabic' : 'font-sans';

  return (
    <html lang={locale} dir={dir} suppressHydrationWarning>
      <head>
        {/* data-cfasync: Cloudflare holds every other script back until the page has loaded.
            These two are only any use before that. */}
        <script
          id="storefront-theme-bootstrap"
          data-cfasync="false"
          dangerouslySetInnerHTML={{ __html: STOREFRONT_THEME_BOOTSTRAP }}
        />
        <script id="early-choices" data-cfasync="false" dangerouslySetInnerHTML={{ __html: earlyChoicesScript() }} />
      </head>
      <body className={`${inter.variable} ${almarai.variable} ${fontClass} storefront-theme`} suppressHydrationWarning>
        <StorefrontThemeProvider>
        <GoogleTagManager containerId="GTM-W9WCZFKM" />
        {/* Google Tag Manager (noscript) */}
        <noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-W9WCZFKM" height="0" width="0" style={{display:'none',visibility:'hidden'}}></iframe></noscript>
        {/* FoxesConnect support widget — the PLAIN support entry (separate from AI
            Search, per the client's 19-20/08 request). Hidden launcher: it opens only
            from the footer "Chat with us" link via the open-chatbot event, so the AI
            Search capsule stays the single floating assistant. Host check runs
            CLIENT-side so pages stay statically rendered. */}
        <script
          dangerouslySetInnerHTML={{ __html: `(function(){try{var h=location.hostname.toLowerCase().replace(/^www\\./,'');if(h!=='egypt-excursionsonline.com')return;var s=document.createElement('script');s.src='https://connect.foxestechnology.com/embed.js?v=20260821-support-entry';s.async=true;s.setAttribute('data-org','eeo');s.setAttribute('data-color','#2563EB');s.setAttribute('data-position','right');s.setAttribute('data-launcher','none');s.setAttribute('data-open-event','open-chatbot');document.body.appendChild(s);}catch(e){}})();` }}
        />
        <NextIntlClientProvider locale={locale} messages={messages}>
          <AuthProvider>
            <SettingsProvider initialLocale={locale}>
              <CartProvider>
                <WishlistProvider>
                  <NavDataProvider destinations={destinations} categories={categories}>
                    {/* Ahead of the page: a long page is still arriving when its first buttons can be tapped. */}
                    <EarlyChoices />
                    {children}
                    <CartSidebar />
                    <WishlistSidebar />
                    <AppToaster direction={dir} dismissLabel={messages.common.dismiss} />
                    <EEOSearchConcierge />
                    <EEOVoiceConcierge />
                  </NavDataProvider>
                </WishlistProvider>
              </CartProvider>
            </SettingsProvider>
          </AuthProvider>
        </NextIntlClientProvider>
        </StorefrontThemeProvider>
      </body>
    </html>
  );
}
