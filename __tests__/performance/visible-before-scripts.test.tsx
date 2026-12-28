/**
 * 28 Dec 2026: on a slow phone the first trip of /tours could be seen after 12.6 seconds, although it
 * was in the page after 2.6: an entrance effect sent it with "opacity: 0" and only the page's scripts
 * took that away. What the server sends must be visible as it is.
 * @jest-environment node
 */
import React from 'react';
import { renderToString } from 'react-dom/server';

jest.unmock('framer-motion');
jest.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));
jest.mock('@/hooks/useSettings', () => ({ useSettings: () => ({ formatPrice: (value: number) => `$${value}`, t: (key: string) => key }) }));
jest.mock('@/contexts/WishlistContext', () => ({ useWishlist: () => ({ isWishlisted: () => false }) }));
// eslint-disable-next-line @next/next/no-img-element
jest.mock('next/image', () => ({ __esModule: true, default: ({ alt }: { alt: string }) => <img alt={alt} /> }));
jest.mock('@/i18n/routing', () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>, useRouter: () => ({}) }));

import ToursClientPage from '@/app/[locale]/tours/ToursClientPage';
import DestinationsClientPage from '@/app/[locale]/destinations/DestinationsClientPage';
import InterestsClientPage from '@/app/[locale]/interests/InterestsClientPage';
import TourCard from '@/components/shared/TourCard';

const trip = { _id: 't1', title: 'Nile trip', slug: 'nile', image: '/t.jpg', duration: '4 hours', discountPrice: 45, categories: [{ name: 'Day' }] };
const place = { _id: 'p1', name: 'Nile trip', slug: 'p', image: '/p.jpg', heroImage: '/p.jpg', tourCount: 3, urlType: 'direct' };

it.each([
  ['all trips', <ToursClientPage key="1" tours={[trip] as never} />],
  ['places', <DestinationsClientPage key="2" destinations={[place] as never} />],
  ['kinds of trip', <InterestsClientPage key="3" categories={[place] as never} />],
  ['attraction card', <TourCard key="4" tour={trip as never} />],
])('%s: nothing waits for the scripts to be seen', (_name, page) => {
  const html = renderToString(page);
  expect(html).toContain('Nile trip');
  expect(html).not.toMatch(/opacity:\s*0[;"]/);
});
