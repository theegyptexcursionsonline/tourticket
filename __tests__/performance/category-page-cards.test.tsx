/**
 * #2591 — the category page now receives lean trip records. Render the real
 * client page from records that went through the same database projection
 * (CATEGORY_TOUR_SELECT / populate selects) and payload mapper the server uses,
 * and check every trip card still shows its title, duration, rating, prices,
 * links and destination, and that the quick-book button gets the trip it
 * books.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  CATEGORY_TOUR_SELECT,
  categoryTourCategorySelect,
  categoryTourDestinationSelect,
  toCategoryCardPayload,
  toCategoryTourPayload,
} from '@/lib/content/storefrontTourPayload';

type Doc = Record<string, unknown>;
const sidebarTours: Doc[] = [];

jest.mock('@/components/Header', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/Footer', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/BookingSidebar', () => ({
  __esModule: true,
  default: ({ tour }: { tour: Doc }) => {
    sidebarTours.push(tour);
    return null;
  },
}));
jest.mock('@/components/RelatedInterests', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/seo/ContextualDiscoveryLinks', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/content/LinkedPageCardsSection', () => ({ __esModule: true, default: () => null }));
jest.mock('@/hooks/useSettings', () => ({
  useSettings: () => ({ formatPrice: (value: number) => `$${value.toFixed(2)}` }),
}));
jest.mock('next-intl', () => {
  // The hero breadcrumb reads its labels from the real English messages.
  const en = jest.requireActual('../../messages/en.json');
  const lookup = (key: string) =>
    key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en) ?? key;
  return { useLocale: () => 'en', useTranslations: () => lookup };
});
jest.mock('next/image', () => ({
  __esModule: true,
  // eslint-disable-next-line @next/next/no-img-element
  default: (props: { src: string; alt: string }) => <img src={props.src} alt={props.alt} />,
}));
const mockPush = jest.fn();
jest.mock('@/i18n/routing', () => ({
  useRouter: () => ({ push: mockPush }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const CategoryPageClient = require('@/app/[locale]/categories/[slug]/CategoryPageClient').default as React.ComponentType<Record<string, unknown>>;

const project = (doc: Doc, select: string): Doc => {
  const keep = new Set(['_id', ...select.split(/\s+/).filter(Boolean)]);
  return Object.fromEntries(Object.entries(doc).filter(([key]) => keep.has(key)));
};

const destination = {
  _id: 'dest-aswan', name: 'Aswan', slug: 'aswan', image: '/aswan.jpg', urlType: 'direct', parentPage: null,
  travelTips: [{ title: 'tip' }], faqs: [{ question: 'q' }], translations: { de: { name: 'Assuan' } },
};
const category = { _id: 'cat-aswan', name: 'Aswan Tours', slug: 'aswan-tours', icon: 'compass', translations: { de: { name: 'Assuan' } } };

const fullTour = (n: number, extra: Doc = {}): Doc => ({
  _id: `tour-${n}`,
  title: `Aswan trip ${n}`,
  description: `Card copy ${n}`,
  slug: `aswan-trip-${n}`,
  urlType: n === 4 ? 'city' : 'direct',
  image: `/trip-${n}.jpg`,
  discountPrice: 80 + n,
  originalPrice: 120 + n,
  pricingSummary: { fromPrice: 75 + n },
  duration: `${n + 4} hours`,
  rating: 4 + n / 10,
  reviewCount: 2 * n,
  bookings: 10 * n,
  highlights: [`Highlight ${n}`],
  bookingOptions: [{ id: `opt-${n}`, price: 80 + n }],
  availability: { type: 'daily', availableDays: [1], slots: [{ time: '08:00', capacity: 5 }] },
  bookingCutoffMinutes: 90,
  itinerary: [{ title: 'not shipped' }],
  translations: { de: { title: 'nicht' } },
  destination: project(destination, categoryTourDestinationSelect('en')),
  category: [project(category, categoryTourCategorySelect('en'))],
  ...extra,
});

const tours = [1, 2, 3, 4, 5].map((n) => toCategoryCardPayload(fullTour(n)));
const panel = (n: number) => toCategoryTourPayload(project(fullTour(n), CATEGORY_TOUR_SELECT));
const pageCategory = { _id: 'cat-aswan', name: 'Aswan Tours', slug: 'aswan-tours', description: 'Aswan', heroImage: '/hero.jpg', images: [] };

describe('category trip cards render from the lean payload (#2591)', () => {
  beforeEach(() => {
    sidebarTours.length = 0;
  });

  it('every trip shows its title and links to its own page, and its destination stays listed', () => {
    render(<CategoryPageClient category={pageCategory} categoryTours={tours} />);

    for (const tour of tours) {
      const expectedHref = tour.urlType === 'city' ? `/aswan/${tour.slug}` : `/${tour.slug}`;
      expect(screen.getAllByText(String(tour.title)).length).toBeGreaterThan(0);
      const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
      expect(hrefs).toContain(expectedHref);
    }
    // The popular-destinations block still gets the destination name and image.
    expect(screen.getAllByAltText('Aswan').some((img) => img.getAttribute('src') === '/aswan.jpg')).toBe(true);
  });

  it('grid cards keep duration, rating, the from price and the struck-through price', () => {
    render(<CategoryPageClient category={pageCategory} categoryTours={tours} />);

    // With five trips the top three by rating become Top Picks; trips 1 and 2 sit in the grid.
    for (const n of [1, 2]) {
      const card = screen.getAllByRole('link', { name: `Aswan trip ${n}` })
        .map((link) => link.closest('div.bg-white'))
        .find(Boolean) as HTMLElement;
      expect(card).toBeTruthy();
      expect(within(card).getByText(`${n + 4} hours`)).toBeInTheDocument();
      expect(within(card).getByText(String(4 + n / 10))).toBeInTheDocument();
      // 19 Nov 2026: the card lists what the trip page heading shows, the
      // cheapest option ($81), not a summary that disagrees with the options.
      expect(within(card).getByText(`$${80 + n}.00`)).toBeInTheDocument();
      expect(within(card).queryByText(`$${75 + n}.00`)).not.toBeInTheDocument();
      expect(within(card).getByText(`$${120 + n}.00`)).toBeInTheDocument();
      expect(within(card).getByRole('img', { name: `Aswan trip ${n}` })).toHaveAttribute('src', `/trip-${n}.jpg`);
    }
  });

  it('no struck-through price when the listed price is not the stored pair', () => {
    const cheaperOption = tours.map((tour) => ({ ...tour, bookingOptions: [{ price: 70 }] }));
    render(<CategoryPageClient category={pageCategory} categoryTours={cheaperOption as never} />);
    const card = screen.getAllByRole('link', { name: 'Aswan trip 1' })
      .map((link) => link.closest('div.bg-white'))
      .find(Boolean) as HTMLElement;
    expect(within(card).getByText('$70.00')).toBeInTheDocument();
    expect(within(card).queryByText('$121.00')).not.toBeInTheDocument();
  });

  const pressCart = (n: number) => {
    const card = screen.getAllByRole('link', { name: `Aswan trip ${n}` })
      .map((link) => link.closest('div.bg-white'))
      .find(Boolean) as HTMLElement;
    const button = within(card).getByRole('button');
    fireEvent.click(button);
    return button;
  };

  it('the page itself carries no extras, days or option names', () => {
    expect(JSON.stringify(tours)).not.toMatch(/addOns|availability|opt-\d|bookingCutoffMinutes/);
  });

  it('quick book reads that trip and opens the sidebar with its booking fields', async () => {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => panel(2) })) as never;
    render(<CategoryPageClient category={pageCategory} categoryTours={tours} />);
    const button = pressCart(2);
    expect(button).toHaveAttribute('aria-busy', 'true');
    await waitFor(() => expect(sidebarTours.length).toBeGreaterThan(0));
    expect(global.fetch).toHaveBeenCalledWith('/api/tours/tour-2/panel?locale=en', { cache: 'no-store' });

    const opened = sidebarTours[sidebarTours.length - 1];
    expect(opened).toMatchObject({
      _id: 'tour-2',
      title: 'Aswan trip 2',
      discountPrice: 82,
      bookingOptions: [{ id: 'opt-2', price: 82 }],
      availability: { type: 'daily', availableDays: [1], slots: [{ time: '08:00', capacity: 5 }] },
      bookingCutoffMinutes: 90,
      destination: { _id: 'dest-aswan', name: 'Aswan', slug: 'aswan' },
    });
    expect(opened).not.toHaveProperty('itinerary');
    expect(opened).not.toHaveProperty('translations');
    expect(button).not.toHaveAttribute('aria-busy');
    // Pressed again: the trip is known by now.
    await act(async () => { fireEvent.click(button); });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('goes to the trip page when the trip cannot be read, and opens no half-filled panel', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    global.fetch = jest.fn(async () => ({ ok: false, status: 500 })) as never;
    render(<CategoryPageClient category={pageCategory} categoryTours={tours} />);
    pressCart(1);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/aswan-trip-1'));
    expect(sidebarTours).toHaveLength(0);
    quiet.mockRestore();
  });

  it('opens the trip pressed last when an earlier answer comes late', async () => {
    const answers: Record<string, () => void> = {};
    global.fetch = jest.fn((url: string) => new Promise((resolve) => {
      const n = Number(/tour-(\d)/.exec(url)![1]);
      answers[n] = () => resolve({ ok: true, json: async () => panel(n) });
    })) as never;
    render(<CategoryPageClient category={pageCategory} categoryTours={tours} />);
    pressCart(1);
    pressCart(2);
    await act(async () => { answers[2](); });
    await act(async () => { answers[1](); });
    expect(new Set(sidebarTours.map((tour) => tour._id))).toEqual(new Set(['tour-2']));
  });
});
