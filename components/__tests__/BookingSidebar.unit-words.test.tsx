import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { render } from '@testing-library/react';
import { TourOptionCard } from '../BookingSidebar';

// Options sold by the couple, family or group read "Per Group: $66.28 · 1
// group" and "Requires at least 4 participants" in English on every site, and
// a dozen notices of the panel did too. Rendered here with the real messages.
let mockLocale = 'en';
jest.mock('next-intl', () => require('@/test-support/blogIntl').realIntl(() => mockLocale));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/hooks/useSettings', () => ({ useSettings: () => ({ formatPrice: (price: number) => `$${price.toFixed(2)}` }) }));
jest.mock('@/hooks/useCart', () => ({ useCart: () => ({ addToCart: jest.fn() }) }));

const option = (type: string, minCapacity: number | null) => ({
  id: 'opt', title: 'Quad', price: 66.28, duration: '2 hours', languages: ['English'], description: '', type, minCapacity,
  highlights: [], timeSlots: [{ id: 's', optionId: 'opt', time: '09:00', price: 66.28, available: 10 }],
});

type CardProps = React.ComponentProps<typeof TourOptionCard>;
function show(locale: string, type: string, minCapacity: number | null, adults: number) {
  mockLocale = locale;
  const { container } = render(
      <TourOptionCard
        {...({
option: option(type, minCapacity), onSelect: jest.fn(), selectedTimeSlot: null, adults, childCount: 0, infantCount: 0,
          tour: { _id: 't', title: 'Trip' },
        } as unknown as CardProps)}
      />,
  );
  return container.textContent ?? '';
}

const WORDS: Record<string, { group: string; two: string; blocked: string }> = {
  en: { group: 'per group', two: '2 couples', blocked: 'Requires at least 4 participants' },
  ar: { group: 'لكل مجموعة', two: 'ثنائيان', blocked: 'يتطلب 4 مشاركين على الأقل' },
  de: { group: 'pro Gruppe', two: '2 Paare', blocked: 'Mindestens 4 Teilnehmer erforderlich' },
  fr: { group: 'par groupe', two: '2 couples', blocked: '4 participants minimum' },
  es: { group: 'por grupo', two: '2 parejas', blocked: 'Se requieren al menos 4 participantes' },
};

describe.each(Object.entries(WORDS))('%s', (locale, words) => {
  it('names the unit, the number of units and why an option is closed', () => {
    expect(show(locale, 'Per Group', null, 2)).toContain(words.group);
    expect(show(locale, 'Per Couple', 2, 4)).toContain(words.two);
    expect(show(locale, 'Per Family', 4, 2)).toContain(words.blocked);
  });

  it('prints no message name and, outside English, no English', () => {
    const text = [show(locale, 'Per Group', null, 2), show(locale, 'Per Family', 4, 2)].join(' ');
    expect(text).not.toMatch(/\b(price|booking|tour)\.[a-zA-Z]+/);
    if (locale !== 'en') expect(text).not.toMatch(/per (group|family)|Requires at least|families/i);
  });
});

it('the panel has no English notice, no dead language button and no invented details', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'components/BookingSidebar.tsx'), 'utf8');
  expect(source).not.toMatch(/toast(\.\w+)?\(\s*['"`][A-Z]/);
  for (const text of ['coming soon', 'Central meeting point', 'Experience our tour', 'expert guide', "'Sunny'", 'Price Breakdown\n', 'Tour Price (']) {
    expect(source).not.toContain(text);
  }
});
