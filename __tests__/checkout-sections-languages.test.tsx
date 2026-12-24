import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { flattenMessages, messagesFor, strictTranslator } from '@/test-support/blogIntl';
import { findHardCodedCopy } from '@/test-support/hardCodedCopy';

// The pickup, payment, sign-in and return parts of checkout printed English on
// the Arabic, German, French and Spanish sites. Every word now comes from the
// language files; these tests read the parts the way a visitor does.
let mockLocale = 'en';
jest.mock('next-intl', () => require('@/test-support/blogIntl').realIntl(() => mockLocale));
jest.mock('@stripe/stripe-js', () => ({ loadStripe: jest.fn(() => null) }));
jest.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ExpressCheckoutElement: () => null, PaymentElement: () => null, useStripe: () => null, useElements: () => null,
}));
jest.mock('@/hooks/useSettings', () => ({
  useSettings: () => ({ formatPrice: (price: number) => `$${price.toFixed(2)}`, selectedCurrency: { code: 'EUR' } }),
}));
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ login: jest.fn(), signup: jest.fn(), isLoading: false }) }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn(), loading: jest.fn() } }));
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('') }));
jest.mock('@/lib/checkout/checkoutAttempt', () => ({ getOrCreateCheckoutAttemptId: () => '123e4567-e89b-42d3-a456-426614174000' }));

import HotelPickupMap from '@/components/HotelPickupMap';
import StripePaymentForm from '@/components/StripePaymentForm';
import PaymentReconciliationNotice from '@/components/PaymentReconciliationNotice';
import AuthModal from '@/components/AuthModal';
import HostedCheckoutReturnPage from '@/app/[locale]/checkout/return/page';
import { checkoutErrorMessage } from '@/lib/checkout/visitorErrors';

const NAMESPACES = ['checkoutPickup', 'checkoutPayment', 'checkoutReturn', 'authModal'];
const OTHERS = ['ar', 'de', 'fr', 'es'];
const wordsOf = (locale: string) => Object.assign({}, ...NAMESPACES.map((name) => flattenMessages(messagesFor(locale)[name], name))) as Record<string, string>;
const english = wordsOf('en');
// Words that are the same in both languages, or names.
const SAME_WORD = new Set(['areas.zamalek', 'areas.maadi', 'areas.nasrCity', 'areas.heliopolis']);
const customer = { email: 'guest@example.com', firstName: 'Guest', lastName: 'Customer', phone: '+201000000000' };
const payment = (extra: Record<string, unknown> = {}) => (
  <StripePaymentForm amount={47.2} currency="USD" customer={customer} cart={[{ id: '507f1f77bcf86cd799439011' }]}
    pricing={{ total: 47.2 }} onSuccess={jest.fn()} onError={jest.fn()} onPriceChanged={jest.fn()} {...extra} />
);

/** No English sentence of these parts is left in what the visitor reads. */
function expectNoEnglish(locale: string) {
  const shown = document.body.textContent || '';
  const mine = wordsOf(locale);
  for (const [key, text] of Object.entries(english)) {
    if (text.includes('{') || text.length < 5 || mine[key] === text) continue;
    if (Object.values(mine).some((word) => word.includes(text))) continue;
    expect({ locale, key, leaked: shown.includes(text) }).toEqual({ locale, key, leaked: false });
  }
}

afterEach(() => { mockLocale = 'en'; });

describe('checkout section words', () => {
  it.each(OTHERS)('%s has every word, translated and well formed', (locale) => {
    const mine = wordsOf(locale);
    expect(Object.keys(mine).sort()).toEqual(Object.keys(english).sort());
    const placeholders = (text: string) => [...new Set([...text.matchAll(/\{(\w+)/g)].map((match) => match[1]))]
      .filter((name) => ['name', 'amount', 'currency', 'price', 'date', 'time', 'total', 'count'].includes(name)).sort();
    for (const [key, text] of Object.entries(mine)) {
      expect(text.trim()).not.toBe('');
      expect({ key, placeholders: placeholders(text) }).toEqual({ key, placeholders: placeholders(english[key]) });
      if (!SAME_WORD.has(key.replace(/^checkoutPickup\./, ''))) expect({ key, same: text === english[key] }).toEqual({ key, same: false });
      if (locale === 'ar') expect({ key, arabic: /[؀-ۿ]/.test(text) }).toEqual({ key, arabic: true });
    }
    // Every message formats, plural forms included, with Western digits.
    const t = strictTranslator(locale, 'checkoutPayment');
    for (const count of [1, 2, 3, 11, 100]) {
      const line = t('windowSummary', { total: '$47.20', count, n: count });
      expect(line).toContain('$47.20');
      expect(line).not.toMatch(/[٠-٩]/);
    }
  });

  it('keeps no fixed wording in the components', () => {
    for (const file of ['components/HotelPickupMap.tsx', 'components/ConfiguredStripePaymentForm.tsx', 'components/StripePaymentForm.tsx',
      'components/PaymentReconciliationNotice.tsx', 'components/AuthModal.tsx', 'app/[locale]/checkout/return/page.tsx']) {
      const found = findHardCodedCopy(file, fs.readFileSync(path.join(process.cwd(), file), 'utf8'))
        // The brand, a sample address, and the area names the operator receives.
        .filter(({ text }) => !['Egypt Excursions Online', 'john@example.com', 'Giza (Pyramids Area)', 'Downtown Cairo', 'Nasr City'].includes(text))
        // Style values handed to Stripe's own fields.
        .filter(({ text }) => !/ solid #|rgba\(|^Inter, ui-sans-serif/.test(text));
      expect({ file, found }).toEqual({ file, found: [] });
    }
  });
});

describe.each(OTHERS)('checkout sections in %s', (locale) => {
  beforeEach(() => { mockLocale = locale; });
  const word = (key: string) => wordsOf(locale)[key];

  it('asks for the pickup place, and stores a popular area in English for the operator', async () => {
    const onLocationSelect = jest.fn();
    render(<HotelPickupMap onLocationSelect={onLocationSelect} />);
    expect(screen.getByText(word('checkoutPickup.question'))).toBeInTheDocument();
    expectNoEnglish(locale);
    fireEvent.click(screen.getByText(word('checkoutPickup.laterTitle')));
    expect(screen.getByText(word('checkoutPickup.laterConfirmedText'))).toBeInTheDocument();
    fireEvent.click(screen.getByText(word('checkoutPickup.change')));
    await act(async () => { fireEvent.click(screen.getByText(word('checkoutPickup.enterTitle'))); });
    fireEvent.click(screen.getByText(word('checkoutPickup.areas.giza')));
    expect(onLocationSelect).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Giza (Pyramids Area)', address: 'Giza (Pyramids Area), Egypt' }));
    expect(screen.getByRole('textbox')).toHaveValue(word('checkoutPickup.areas.giza'));
    expect(screen.getByText(word('checkoutPickup.areas.giza'))).toBeInTheDocument();
    expectNoEnglish(locale);
  });

  it('keeps a hotel typed by hand, and says so when the map is refused', async () => {
    const previous = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = 'refused-key';
    const onLocationSelect = jest.fn();
    const onNameChange = jest.fn();
    const { container } = render(<HotelPickupMap onLocationSelect={onLocationSelect} onNameChange={onNameChange} />);
    await act(async () => { fireEvent.click(screen.getByText(word('checkoutPickup.enterTitle'))); });
    // What Google draws into the map's element before it refuses the key.
    const drawn = container.querySelector('.h-\\[280px\\] > div')!;
    drawn.innerHTML = '<div class="gm-err-container">Oops! Something went wrong.</div>';
    // Google calls this when it does not accept the site's key.
    await act(async () => { window.gm_authFailure?.(); });
    expect(screen.getByText(word('checkoutPickup.mapUnavailable'))).toBeInTheDocument();
    expect(container.querySelector('.gm-err-container')).toBeNull();
    fireEvent.click(screen.getByText(word('checkoutPickup.areas.giza')));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' Steigenberger Hurghada ' } });
    // The area chosen before no longer goes with the hotel typed after it.
    expect(onLocationSelect).toHaveBeenLastCalledWith(null);
    expect(onNameChange).toHaveBeenLastCalledWith('Steigenberger Hurghada');
    expect(screen.getByText(word('checkoutPickup.nameOnlyHint'))).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(word('checkoutPickup.clear')));
    expect(onNameChange).toHaveBeenLastCalledWith('');
    delete window.googleMapsRefused;
    delete window.googleMapsScriptLoaded;
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = previous;
  });

  it.each(['modal', 'inline', 'hosted'])('shows the %s payment section', async (experience) => {
    global.fetch = jest.fn();
    await act(async () => { render(payment({ experience, customer: { ...customer, phone: '' } })); });
    expect(document.body.textContent).toContain(word('checkoutPayment.totalDue'));
    expectNoEnglish(locale);
  });

  it('opens the payment window and explains a refused departure in this language', async () => {
    jest.useFakeTimers();
    try {
      const onError = jest.fn();
      global.fetch = jest.fn().mockResolvedValue({
        status: 409, ok: false, json: async () => ({ success: false, code: 'DEPARTURE_NOT_FUTURE', message: 'Bookings for this departure are closed.' }),
      });
      render(payment({ onError }));
      fireEvent.click(screen.getByRole('button', { name: word('checkoutPayment.continue') }));
      await act(async () => { await jest.advanceTimersByTimeAsync(0); });
      expect(screen.getByRole('dialog')).toHaveTextContent('$47.20');
      expectNoEnglish(locale);
      await act(async () => { await jest.advanceTimersByTimeAsync(1600); });
      expect(onError).toHaveBeenCalledWith(word('checkoutPayment.errors.departureClosed'));
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expectNoEnglish(locale);
    } finally { jest.useRealTimers(); }
  });

  it('shows the received-payment notice, the sign-in window and the return page', async () => {
    const view = render(<PaymentReconciliationNotice checking={false} onRetry={jest.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent(word('checkoutPayment.receivedNotice'));
    view.unmount();
    const auth = render(<AuthModal isOpen onClose={jest.fn()} />);
    expect(screen.getByRole('heading')).toHaveTextContent(word('authModal.welcomeBack'));
    expectNoEnglish(locale);
    fireEvent.click(screen.getByRole('button', { name: word('authModal.signUp') }));
    expect(screen.getByRole('heading')).toHaveTextContent(word('authModal.createAccount'));
    expectNoEnglish(locale);
    auth.unmount();
    render(<HostedCheckoutReturnPage />);
    await waitFor(() => expect(document.body.textContent).toContain(word('checkoutReturn.invalidLink')));
    expect(document.body.textContent).toContain(word('checkoutReturn.errorBody'));
    expectNoEnglish(locale);
  });
});

describe('checkout answers from the server', () => {
  const t = strictTranslator('ar', 'checkoutPayment') as never;
  const ar = wordsOf('ar');

  it('keeps the server wording on the English site', () => {
    expect(checkoutErrorMessage({ payload: { code: 'INVENTORY_BUSY', message: 'Inventory is busy.' }, locale: 'en', t, fallback: 'F' })).toBe('Inventory is busy.');
    expect(checkoutErrorMessage({ payload: null, locale: 'en', t, fallback: 'F' })).toBe('F');
  });

  it('gives other languages the wording for the code, never the English message', () => {
    const say = (payload: unknown, status?: number) => checkoutErrorMessage({ payload, status, locale: 'ar', t, fallback: 'F' });
    expect(say({ code: 'CHECKOUT_ALREADY_PAID', message: 'Already paid.' })).toBe(ar['checkoutPayment.errors.alreadyPaid']);
    expect(say({ message: 'Too many requests' }, 429)).toBe(ar['checkoutPayment.errors.busy']);
    expect(say({ code: 'SOMETHING_NEW', message: 'New English text' })).toBe('F');
    expect(say({ code: 'constructor', message: 'x' })).toBe('F');
  });
});
