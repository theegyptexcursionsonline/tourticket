import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { flattenMessages, messagesFor, strictTranslator } from '@/test-support/blogIntl';
import { findHardCodedCopy } from '@/test-support/hardCodedCopy';

// The search cards, favourites, account, category list and contact pages printed
// English on the Arabic, German, French and Spanish sites.
let mockLocale = 'en';
const mockPush = jest.fn();
const mockAdd = jest.fn();
const mockRemove = jest.fn();
let mockWishlist: Array<Record<string, unknown>> = [];
jest.mock('next-intl', () => require('@/test-support/blogIntl').realIntl(() => mockLocale));
jest.mock('@/i18n/routing', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
  usePathname: () => '/user/dashboard',
}));
jest.mock('next/navigation', () => ({ useParams: () => ({ id: 'b1' }), useRouter: () => ({ push: jest.fn(), replace: jest.fn() }), usePathname: () => '/' }));
const mockAuth = { user: { name: 'Mona Adel', firstName: 'Mona', lastName: 'Adel', email: 'qa@example.com', createdAt: '2026-02-01T00:00:00.000Z' }, token: 'token', isAuthenticated: true, logout: jest.fn() };
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@/contexts/WishlistContext', () => ({ useWishlist: () => ({ wishlist: mockWishlist, addToWishlist: mockAdd, removeFromWishlist: mockRemove }) }));
jest.mock('@/hooks/useSettings', () => ({ useSettings: () => ({ formatPrice: (price: number) => `$${price.toFixed(2)}` }) }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn(), loading: jest.fn() }) }));
jest.mock('qrcode', () => ({ __esModule: true, default: { toDataURL: async () => 'data:image/png;base64,AAAA' } }));
jest.mock('@/components/Header', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/Footer', () => ({ __esModule: true, default: () => null }));

import toast from 'react-hot-toast';
import TourCard from '@/components/user/TourCard';
import FavoritesClientPage from '@/app/[locale]/user/favorites/FavoritesClientPage';
import DashboardPage from '@/app/[locale]/user/dashboard/page';
import BookingsPage from '@/app/[locale]/user/bookings/page';
import BookingDetailPage from '@/app/[locale]/user/bookings/[id]/page';
import ProfilePage from '@/app/[locale]/user/profile/page';
import UserSidebar from '@/components/user/UserSidebar';
import InterestsClientPage from '@/app/[locale]/interests/InterestsClientPage';
import ContactClientPage from '@/app/[locale]/contact/ContactClientPage';
import ToursClientPage from '@/app/[locale]/tours/ToursClientPage';
import { categoryPageCopyFor } from '@/app/[locale]/categories/[slug]/CategoryPageClient';
import { localePrefix } from '@/i18n/config';
import { bookingDay } from '@/lib/i18n/accountFormat';
import { localizeReferences } from '@/lib/i18n/contentLocalization';
import { toToursIndexPayload } from '@/lib/content/storefrontTourPayload';

const NAMESPACES = ['tourCard', 'favorites', 'account', 'interestsPage', 'contactPage'];
const OTHERS = ['ar', 'de', 'fr', 'es'];
const wordsOf = (locale: string) => Object.assign({}, ...NAMESPACES.map((name) => flattenMessages(messagesFor(locale)[name], name))) as Record<string, string>;
const english = wordsOf('en');
const tour = { _id: 't1', title: 'Giza', slug: 'giza', image: '/g.jpg', duration: '4 hours', rating: 4.5, discountPrice: 60, pricingSummary: { fromPrice: 60 } };
const booking = {
  _id: 'b1', bookingReference: 'EEO-1', tour, date: '2027-01-12T00:00:00.000Z', dateString: '2027-01-12', bookingDate: '2027-01-12T00:00:00.000Z',
  bookingTime: '08:00', time: '08:00', guests: 3, participants: 3, adultGuests: 2, childGuests: 1, totalPrice: 129.6, status: 'Confirmed',
  createdAt: '2026-12-01T10:00:00.000Z', paymentMethod: 'card', selectedAddOns: { a1: 3 }, addOnQuantityVersion: 1,
  selectedAddOnDetails: { a1: { title: 'Lunch', price: 5, perGuest: true } }, selectedBookingOption: { _id: 'o', title: 'Shared', price: 40, type: 'Per Person' }, specialRequests: 'x', emergencyContact: 'y',
};

const answer = (data: unknown, status = 200) => ({ ok: status < 400, status, json: async () => ({ success: status < 400, data }) }) as Response;

function expectNoEnglish(locale: string) {
  const shown = document.body.textContent || '';
  const mine = wordsOf(locale);
  for (const [key, text] of Object.entries(english)) {
    if (/[{<]/.test(text) || text.length < 5 || mine[key] === text) continue;
    if (Object.values(mine).some((word) => word.includes(text))) continue;
    expect({ locale, key, leaked: shown.includes(text) }).toEqual({ locale, key, leaked: false });
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  mockWishlist = [];
  global.fetch = jest.fn(async (url: RequestInfo | URL) => (String(url).includes('/api/bookings/b1') ? answer(booking) : answer([booking]))) as unknown as typeof fetch;
});
afterEach(() => { mockLocale = 'en'; });

describe('wording', () => {
  it.each(OTHERS)('%s has every word, translated and well formed', (locale) => {
    const mine = wordsOf(locale);
    expect(Object.keys(mine).sort()).toEqual(Object.keys(english).sort());
    for (const [key, text] of Object.entries(mine)) {
      expect(text.trim()).not.toBe('');
      if (locale === 'ar') expect({ key, arabic: /[؀-ۿ]/.test(text) }).toEqual({ key, arabic: true });
      const t = strictTranslator(locale);
      const tag = (words: React.ReactNode) => words;
      const values = { count: 3, n: 3, title: 'T', email: 'E', name: 'N', date: 'D', id: 'I', amount: '$1', phone: 'P', units: 'U', query: 'Q', reason: 'R', privacy: tag, terms: tag };
      expect(() => (text.includes('<') ? t.rich(key, values) : t(key, values))).not.toThrow();
    }
  });

  it('no visitor language is missing its accents again', () => {
    const lost: Record<string, RegExp> = {
      de: /\b(fur|loschen|Agypten|Aktivitaten|nachstes|zuruck|verfugbar|spater)\b/i,
      fr: /\b(activites|Egypte|criteres|reservations?|experiences?|Selectionner|succes|oublie)\b/,
      es: /\b(contrasena|sesion|proxima|Categorias|Duracion|telefono|busqueda|informacion|Piramides)\b/i,
    };
    for (const [locale, pattern] of Object.entries(lost)) {
      const found = Object.entries(flattenMessages(messagesFor(locale))).filter(([, text]) => pattern.test(text));
      expect({ locale, found }).toEqual({ locale, found: [] });
    }
  });

  it('keeps no fixed wording in the pages', () => {
    const allowed = ['Egypt Excursions Online', 'john@example.com', 'Website', 'EN'];
    for (const file of ['components/user/TourCard.tsx', 'components/user/UserSidebar.tsx', 'components/WishlistSidebar.tsx', 'components/ProtectedRoute.tsx',
      'app/[locale]/user/dashboard/page.tsx', 'app/[locale]/user/bookings/page.tsx', 'app/[locale]/user/profile/page.tsx', 'app/[locale]/user/favorites/FavoritesClientPage.tsx',
      'app/[locale]/interests/InterestsClientPage.tsx']) {
      const found = findHardCodedCopy(file, fs.readFileSync(path.join(process.cwd(), file), 'utf8')).filter(({ text }) => !allowed.includes(text));
      expect({ file, found }).toEqual({ file, found: [] });
    }
  });
});

describe.each(OTHERS)('pages in %s', (locale) => {
  beforeEach(() => { mockLocale = locale; });

  it('account pages', async () => {
    const words = wordsOf(locale);
    const { unmount } = render(<><UserSidebar /><DashboardPage /></>);
    await screen.findByText('Giza');
    expect(document.body.textContent).toContain(words['account.upcomingBookings']);
    expect(document.body.textContent).toContain(bookingDay('2027-01-12', locale));
    expectNoEnglish(locale);
    unmount();
    const list = render(<BookingsPage />);
    fireEvent.click(await screen.findByText(words['account.viewDetails']));
    expect(mockPush).toHaveBeenCalledWith('/user/bookings/b1');
    expectNoEnglish(locale);
    list.unmount();
    const detail = render(<BookingDetailPage />);
    await screen.findByText(words['account.detail.title']);
    expect(document.body.textContent).toContain('$129.60');
    fireEvent.click(screen.getByText(words['account.detail.cancel']));
    expect(screen.getByText(words['account.detail.cancelQuestion'])).toBeInTheDocument();
    expectNoEnglish(locale);
    detail.unmount();
    render(<ProfilePage />);
    fireEvent.click(screen.getByText(words['account.profile.password']));
    expect(screen.getByText(words['account.profile.passwordHint'])).toBeInTheDocument();
    expectNoEnglish(locale);
  });

  it('favourites, category list and contact', async () => {
    mockWishlist = [tour];
    const { unmount } = render(<FavoritesClientPage />);
    expectNoEnglish(locale);
    unmount();
    const interests = render(<InterestsClientPage categories={[{ _id: 'c', name: 'N', slug: 'n', tourCount: 3 }] as never} />);
    expectNoEnglish(locale);
    interests.unmount();
    await act(async () => { render(<ContactClientPage />); });
    expect(screen.getByText(wordsOf(locale)['contactPage.viewMap']).closest('a')).toHaveAttribute('href', expect.stringContaining('google.com/maps'));
    expectNoEnglish(locale);
  });

  it('category page headings', () => {
    const copy = categoryPageCopyFor(locale) as unknown as Record<string, unknown>;
    const base = categoryPageCopyFor('en') as unknown as Record<string, unknown>;
    for (const key of ['availableTours', 'viewDetails', 'noToursFound', 'exploreAllTours', 'quickFacts']) expect(copy[key]).not.toBe(base[key]);
  });
});

describe('what the pages do', () => {
  it('a card shows a score only when reviews back it, and the heart takes a tour out again', () => {
    const { rerender } = render(<TourCard tour={tour as never} />);
    expect(screen.queryByText('4.5')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add Giza to favorites' }));
    expect(mockAdd).toHaveBeenCalledTimes(1);
    mockWishlist = [tour];
    rerender(<TourCard tour={{ ...tour, reviewCount: 3 } as never} />);
    expect(screen.getByText('4.5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Giza from favorites' }));
    expect(mockRemove).toHaveBeenCalledWith('t1');
    expect(toast.success).toHaveBeenLastCalledWith('Giza was removed from your favorites.');
  });

  it('the dashboard still opens when the tour of a booking is gone', async () => {
    global.fetch = jest.fn(async () => answer([{ ...booking, _id: 'b2', tour: null }, booking])) as unknown as typeof fetch;
    render(<DashboardPage />);
    expect(await screen.findByText('Giza')).toBeInTheDocument();
  });

  it('a missing booking says so, and a failed load can be tried again', async () => {
    global.fetch = jest.fn(async () => answer(null, 404)) as unknown as typeof fetch;
    const { unmount } = render(<BookingDetailPage />);
    expect(await screen.findByText('Booking not found')).toBeInTheDocument();
    unmount();
    global.fetch = jest.fn(async () => answer(null, 500)) as unknown as typeof fetch;
    render(<BookingDetailPage />);
    expect(await screen.findByText('We could not load this booking')).toBeInTheDocument();
  });

  it.each([
    ['money back to the card', { refundState: 'succeeded', refundAmount: 129.6 }, 'You get back everything you paid: $129.60, to your original'],
    ['money to return by hand', { refundState: 'manual_required', refundAmount: 0, refundRequestedAmount: 40 }, 'You get back everything you paid: $40.00. You did not pay by card'],
    ['nothing paid', { refundState: 'not_required', refundAmount: 0 }, 'nothing left to pay or refund'],
    ['no refund record yet', {}, 'being returned to you in full'],
  ])('a booking we cancelled says so: %s', async (_label, fields, words) => {
    global.fetch = jest.fn(async () => answer({ ...booking, status: 'Cancelled', cancelledBy: 'company', refundReason: 'Boat out of service', ...fields })) as unknown as typeof fetch;
    render(<BookingDetailPage />);
    expect(await screen.findByText('We had to cancel this booking')).toBeInTheDocument();
    expect(document.body.textContent).toContain(words);
  });

  it('a booking the customer cancelled, or one from before, carries no such note', async () => {
    for (const cancelledBy of ['customer', undefined]) {
      global.fetch = jest.fn(async () => answer({ ...booking, status: 'Cancelled', cancelledBy, refundState: 'succeeded', refundAmount: 64.8 })) as unknown as typeof fetch;
      const { unmount } = render(<BookingDetailPage />);
      expect((await screen.findAllByText('Cancelled')).length).toBeGreaterThan(0);
      expect(screen.queryByText('We had to cancel this booking')).not.toBeInTheDocument();
      unmount();
    }
  });

  it('saving the profile keeps the location and bio written before, and never wipes them unread', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const serve = (stored: unknown, status: number) => {
      global.fetch = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'PUT') { sent.push(JSON.parse(String(init.body))); return answer({}); }
        return answer(stored, status);
      }) as unknown as typeof fetch;
    };
    serve({ bio: 'Diver', location: 'Cairo' }, 200);
    const { unmount } = render(<ProfilePage />);
    await waitFor(() => expect(screen.getByDisplayValue('Diver')).toBeInTheDocument());
    fireEvent.click(screen.getByText('Save Changes'));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ bio: 'Diver', location: 'Cairo' });
    unmount();
    serve(null, 500);
    render(<ProfilePage />);
    fireEvent.click(screen.getByText('Save Changes'));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).not.toHaveProperty('bio');
    expect(sent[1]).not.toHaveProperty('location');
  });

  it('a booking date reads as the same day in every time zone', () => {
    expect(bookingDay('2026-11-26T00:00:00.000Z', 'en')).toBe('Thursday, November 26, 2026');
    // Midnight in Cairo, winter and summer time, as bookings without a separate day keep it.
    expect(bookingDay('2026-11-25T22:00:00.000Z', 'en')).toBe('Thursday, November 26, 2026');
    expect(bookingDay('2025-09-21T21:00:00.000Z', 'en')).toBe('Monday, September 22, 2025');
    expect(bookingDay('2026-11-26T12:00:00.000Z', 'en')).toBe('Thursday, November 26, 2026');
    expect(bookingDay('2026-11-26', 'ar')).toMatch(/26/);
    for (const nothing of ['', null, undefined, 'soon']) expect(bookingDay(nothing, 'en')).toBe('');
  });

  it('the all-tours page filters by each of the categories a tour holds, in the page language', () => {
    const categories = [{ _id: 'c1', name: 'Cairo Tours', translations: { ar: { name: 'جولات القاهرة' } } }, { _id: 'c2', name: 'Giza Tours', translations: { ar: { name: 'جولات الجيزة' } } }];
    const payload = (id: string, held: unknown) => toToursIndexPayload({ ...tour, _id: id, title: id, categories: localizeReferences(held, 'ar', ['name']) });
    mockLocale = 'ar';
    render(<ToursClientPage tours={[payload('both', categories), payload('one', [categories[0]])] as never} />);
    fireEvent.click(screen.getByText('الفلاتر'));
    fireEvent.click(screen.getByRole('button', { name: 'جولات الجيزة' }));
    expect(screen.getByRole('heading', { name: 'both' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'one' })).not.toBeInTheDocument();
    expect(localizeReferences(null, 'ar', ['name'])).toBeNull();
    expect(localizeReferences('id-only', 'ar', ['name'])).toBe('id-only');
  });
});

describe('links keep the language', () => {
  it('no page links or sends a visitor by an address without the language', () => {
    // A plain <a>, next/link or window.location with a bare path opens the English page.
    const files = ['components/Header.tsx', 'components/Header2.tsx', 'components/InterestGridServer.tsx', 'components/AboutUs.tsx',
      'app/[locale]/destinations/[slug]/DestinationPageClient.tsx', 'app/[locale]/categories/[slug]/CategoryPageClient.tsx', 'app/[locale]/checkout/page.tsx',
      'app/[locale]/faqs/FAQsClientPage.tsx', 'app/[locale]/about/page.tsx', 'app/[locale]/careers/CareersClientPage.tsx', 'app/[locale]/contact/ContactClientPage.tsx',
      'app/[locale]/signup/SignupClient.tsx', 'app/[locale]/user/bookings/page.tsx', 'app/[locale]/user/bookings/[id]/page.tsx'];
    for (const file of files) {
      const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
      expect({ file, plainAnchor: source.match(/<a\s[^>]*href=(\{contentPath\(|"\/)[^>]*/g) }).toEqual({ file, plainAnchor: null });
      expect({ file, bareLocation: source.match(/location\.href = [`'"]\/[^`'"]*/g) }).toEqual({ file, bareLocation: null });
      if (file !== 'components/InterestGridServer.tsx') expect({ file, nextLink: /from ['"]next\/link['"]/.test(source) }).toEqual({ file, nextLink: false });
    }
  });

  it('reads the language of an address', () => {
    expect(['/ar/user', '/de', 'fr', '/en/x', '/tours', '/arabia', '', null].map((value) => localePrefix(value))).toEqual(['/ar', '/de', '/fr', '', '', '', '', '']);
  });
});
