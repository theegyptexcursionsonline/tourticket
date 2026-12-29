import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { flattenMessages, messagesFor } from '@/test-support/blogIntl';
import { findHardCodedCopy } from '@/test-support/hardCodedCopy';
import { fill } from '@/lib/i18n/fill';
import { pageText, type PageTexts } from '@/lib/i18n/pageText';
import { FALLBACK_CONFIG } from '@/lib/toolsApi';
import { NATIONALITIES, nationalitiesIn } from '@/lib/tools/visa';
import { OFFICIAL_TOOLS } from '@/lib/tools/catalog';

// About, careers, questions, Egypt, the tools and the ticket check were English on the Arabic,
// German, French and Spanish sites (29 Dec 2026). Their words live in content/pages.
let mockLocale = 'en';
jest.mock('next-intl', () => require('@/test-support/blogIntl').realIntl(() => mockLocale));
jest.mock('@/i18n/routing', () => ({
  routing: { locales: ['en', 'ar', 'es', 'fr', 'de'], defaultLocale: 'en' },
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
jest.mock('@/components/Header', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/Footer', () => ({ __esModule: true, default: () => null }));

import BookingCheckClient from '@/app/[locale]/booking/verify/[reference]/BookingCheckClient';
import FAQsClientPage from '@/app/[locale]/faqs/FAQsClientPage';
import TripCostCalculator from '@/components/tools/TripCostCalculator';
import VisaChecker from '@/components/tools/VisaChecker';

const OTHERS = ['ar', 'de', 'fr', 'es'] as const;
const texts = (locale: string) => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'content/pages', `${locale}.json`), 'utf8')) as PageTexts;
type Leaves = Record<string, string>;
const leaves = (node: unknown, prefix = ''): Leaves => (typeof node === 'string'
  ? { [prefix]: node }
  : Object.entries(node as Record<string, unknown>).reduce<Leaves>((all, [key, value]) => ({ ...all, ...leaves(value, prefix ? `${prefix}.${key}` : key) }), {}));
const english = leaves(texts('en'));

afterEach(() => { mockLocale = 'en'; });

describe.each(OTHERS)('the long pages in %s', (locale) => {
  const mine = leaves(texts(locale));

  it('has every sentence, in its own language, with the same places to fill in', () => {
    expect(Object.keys(mine).sort()).toEqual(Object.keys(english).sort());
    const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort();
    // One traveller needs no number in Arabic: "one traveller" is a word.
    const wordForOne = new Set(['cost.party.one']);
    for (const [key, text] of Object.entries(mine)) {
      if (english[key] && !wordForOne.has(key)) expect({ key, names: names(text) }).toEqual({ key, names: names(english[key]) });
      if (english[key]) expect({ key, empty: text.trim() === '' }).toEqual({ key, empty: false });
      if (locale === 'ar' && text) expect({ key, arabic: /[؀-ۿ]/.test(text) }).toEqual({ key, arabic: true });
      // A sentence of four words or more is never the English one.
      if (english[key].split(' ').length > 3) expect({ key, translated: text !== english[key] }).toEqual({ key, translated: true });
    }
  });

  it('promises the same refunds as the home page', () => {
    const home = flattenMessages({ items: Object.fromEntries((messagesFor(locale).faq as { items: Array<{ answer: string }> }).items.map((item, index) => [String(index), item.answer])) });
    expect(texts(locale).about.cancelText).toBe(home['items.0']);
    expect(texts(locale).faqs.groups[1].faqs[0].answer).toBe(home['items.0']);
    expect(texts(locale).faqs.groups[1].faqs[4].answer).toBe(home['items.6']);
  });

  it('shows questions, calculator and visa check without English', async () => {
    mockLocale = locale;
    const text = texts(locale);
    const { unmount } = render(<FAQsClientPage text={text.faqs} hero={text.hero} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(text.faqs.title);
    expect(document.body.textContent).not.toMatch(/How do I|Yes, |Contact Us|Travel Buddy/);
    unmount();
    const calculator = render(<TripCostCalculator config={FALLBACK_CONFIG} text={text.cost} freeTool={text.tools.freeTool} />);
    expect(document.body.textContent).toContain(text.cost.regions.redsea);
    expect(document.body.textContent).not.toMatch(/Red Sea|per person|traveller|Hurghada \/ Red|\/day/);
    calculator.unmount();
    const list = nationalitiesIn(NATIONALITIES, locale);
    render(<VisaChecker nationalities={list} evisaCost={30} text={text.visa} freeTool={text.tools.freeTool} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'germany' } });
    expect(document.body.textContent).toContain(text.visa.results.evisa_or_arrival.requirement);
    expect(document.body.textContent).toContain(fill(text.visa.citizens, { country: list.find((entry) => entry.slug === 'germany')!.name }));
    expect(document.body.textContent).not.toMatch(/Germany|citizens|Passport valid|Guidance only/);
  });
});

it('an unknown language reads English, and an unknown name in a sentence stays visible', async () => {
  expect((await pageText('xx', 'about')).title).toBe('About Egypt Excursions Online');
  expect(fill('{a} of {b}', { a: 1 })).toBe('1 of {b}');
});

it('every official tool has its words', () => {
  for (const tool of OFFICIAL_TOOLS) {
    expect(texts('en').tools.list[tool.id]).toEqual({ name: tool.name, description: tool.description });
    expect(texts('en').tools.categories[tool.category]).toBe(tool.category);
  }
});

it('every listed country has a name in every language', () => {
  expect(nationalitiesIn(NATIONALITIES, 'en')).toBe(NATIONALITIES);
  const german = nationalitiesIn([...NATIONALITIES, { slug: 'new-land', name: 'New Land' }], 'de');
  expect(german.find(({ slug }) => slug === 'germany')?.name).toBe('Deutschland');
  expect(german.find(({ slug }) => slug === 'new-land')?.name).toBe('New Land');
  const arabic = nationalitiesIn(NATIONALITIES, 'ar');
  expect(arabic.filter(({ name }) => !/[؀-ۿ]/.test(name))).toEqual([]);
});

it('the pages hold no fixed wording', () => {
  const allowed = ['Egypt Excursions Online', '(prefers-reduced-motion: reduce)', 'HTTP', 'WhatsApp'];
  for (const file of ['app/[locale]/about/page.tsx', 'app/[locale]/careers/CareersClientPage.tsx', 'app/[locale]/faqs/FAQsClientPage.tsx',
    'app/[locale]/egypt/EgyptHeroClient.tsx', 'app/[locale]/egypt/EgyptToursClient.tsx', 'app/[locale]/booking/verify/[reference]/BookingCheckClient.tsx',
    'components/tools/ToolsChrome.tsx', 'components/tools/EmbedCode.tsx', 'components/tools/TripCostCalculator.tsx', 'components/tools/VisaChecker.tsx',
    'components/navigation/ContentBreadcrumbs.tsx', 'components/shared/TourCard.tsx', 'components/shared/CurrencyLanguageSwitcher.tsx']) {
    const found = findHardCodedCopy(file, fs.readFileSync(path.join(process.cwd(), file), 'utf8')).filter(({ text }) => !allowed.includes(text) && !/(^| )(px|text|rounded)-/.test(text));
    expect({ file, found }).toEqual({ file, found: [] });
  }
});

describe('the ticket check', () => {
  const booking = { bookingReference: 'EEO-20270112-AB12', tour: { title: 'Giza' }, date: '2027-01-12T00:00:00.000Z', time: '08:00', guests: 2 };
  const show = async (answer: { status: number; body?: unknown }, locale = 'en') => {
    mockLocale = locale;
    global.fetch = jest.fn(async () => ({ ok: answer.status < 400, status: answer.status, json: async () => answer.body })) as unknown as typeof fetch;
    const view = render(<BookingCheckClient reference="EEO-20270112-AB12" text={texts(locale).check} />);
    await waitFor(() => expect(screen.queryByText(texts(locale).check.loading)).toBeNull());
    return view;
  };

  it('greets only a booking that stands as confirmed', async () => {
    const good = await show({ status: 200, body: { booking: { ...booking, status: 'Confirmed' } } });
    expect(screen.getByText('Booking Verified')).toBeInTheDocument();
    good.unmount();
    for (const status of ['Cancelled', 'Refunded', 'Pending', 'Partial_Refund']) {
      const view = await show({ status: 200, body: { booking: { ...booking, status } } });
      expect(screen.getByText('Booking Found')).toBeInTheDocument();
      expect(screen.queryByText(/Verified|details are confirmed/)).toBeNull();
      expect(screen.getByText(status.replace('_', ' '))).toBeInTheDocument();
      view.unmount();
    }
  });

  it('says "not found" for a reference that cannot exist, and "could not check" when the read failed', async () => {
    for (const status of [400, 404]) {
      const view = await show({ status });
      expect(screen.getByText('Booking Not Found')).toBeInTheDocument();
      expect(screen.queryByRole('button')).toBeNull();
      view.unmount();
    }
    for (const status of [429, 500]) {
      const view = await show({ status });
      expect(screen.getByText('Could Not Check This Booking')).toBeInTheDocument();
      view.unmount();
    }
    await show({ status: 500 });
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ booking: { ...booking, status: 'Confirmed' } }) })) as unknown as typeof fetch;
    await act(async () => { fireEvent.click(screen.getByRole('button')); });
    expect(await screen.findByText('Booking Verified')).toBeInTheDocument();
  });

  it.each(OTHERS)('reads in %s', async (locale) => {
    await show({ status: 200, body: { booking: { ...booking, status: 'Cancelled' } } }, locale);
    expect(document.body.textContent).toContain((messagesFor(locale).account as { status: Record<string, string> }).status.Cancelled);
    expect(document.body.textContent).not.toMatch(/Cancelled|Booking|Guests|January|Need Help/);
  });
});
