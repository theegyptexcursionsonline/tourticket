/**
 * The attraction page's introduction sits directly under the hero. It used to
 * be sent with opacity 0 and appear only after the page's scripts ran, which
 * delayed the largest text on a phone's first screens. The server's HTML must
 * show it.
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

jest.mock('@/components/RelatedInterests', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/PopularInterestsGrid', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/shared/TourCard', () => ({ __esModule: true, default: ({ tour }: { tour: { title: string } }) => <article>{tour.title}</article> }));
jest.mock('@/components/content/LinkedPageCardsSection', () => ({ __esModule: true, default: () => null }));
jest.mock('@/hooks/useSettings', () => ({
  useSettings: () => ({ formatPrice: (value: number) => `$${value.toFixed(2)}` }),
}));
jest.mock('next-intl', () => {
  const messages = jest.requireActual('../messages/ar.json');
  const lookup = (key: string) =>
    key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages) ?? key;
  return { useLocale: () => 'ar', useTranslations: () => lookup };
});
jest.mock('next/image', () => ({
  __esModule: true,
  default: (props: { src: string; alt: string; fetchPriority?: string; priority?: boolean }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={props.src} alt={props.alt} data-priority={String(Boolean(props.priority))} data-fetch-priority={props.fetchPriority} />
  ),
}));
jest.mock('@/i18n/routing', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

/* eslint-disable-next-line @typescript-eslint/no-require-imports */
const AttractionLandingPage = require('@/components/AttractionLandingPage').default as React.ComponentType<Record<string, unknown>>;

const INTRO = 'متحف الجيولوجيا المصري يعرض المعادن والصخور والحفريات';

const attraction = {
  _id: 'a1', title: 'متحف الجيولوجيا المصري', slug: 'egyptian-geology-museum', description: INTRO,
  longDescription: `${INTRO} مع قاعات إضافية`, heroImage: '/hero.jpg', images: [], highlights: [], features: [],
  faqs: [], travelTips: [], tours: [], totalTours: 0, reviews: [], gridTitle: '', showStats: true,
  isPublished: true, featured: false, pageTemplate: 'immersive',
};

describe('attraction page first paint', () => {
  const html = renderToStaticMarkup(<AttractionLandingPage attraction={attraction} linkedPages={[]} />);

  it('sends the introduction visible, not waiting for scripts', () => {
    const at = html.indexOf(INTRO);
    expect(at).toBeGreaterThan(-1);
    // The wrapper that carries the paragraph, back to the start of its section.
    const lead = html.slice(html.lastIndexOf('<section', at), at);
    expect(lead).not.toMatch(/opacity:\s*0/);
  });

  it('sends the heading visible and loads the hero photo first', () => {
    const heading = html.slice(0, html.indexOf('</h1>'));
    expect(heading).toContain('متحف الجيولوجيا المصري');
    expect(heading).not.toMatch(/opacity:\s*0/);
    expect(html).toMatch(/<img src="\/hero\.jpg"[^>]*data-priority="true"[^>]*data-fetch-priority="high"/);
  });
});
