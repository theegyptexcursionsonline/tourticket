import { fireEvent, render, screen, waitFor } from '@testing-library/react';

// The words themselves are under test: this stand-in reads the real message files.
let mockWords: Record<string, unknown> = {};
let mockLocale = 'en';
jest.mock('next-intl', () => ({
  useLocale: () => mockLocale,
  useTranslations: () => (key: string, values: Record<string, string> = {}) => {
    const text = key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], mockWords);
    if (typeof text !== 'string') throw new Error(`no words for ${key}`);
    return text.replace(/\{(\w+)\}/g, (_all, name: string) => values[name] ?? `{${name}}`);
  },
}));

import ConfirmAddressNotice from '../account/ConfirmAddressNotice';
import en from '@/messages/en.json';
import ar from '@/messages/ar.json';
import de from '@/messages/de.json';
import fr from '@/messages/fr.json';
import es from '@/messages/es.json';

const all = { en, ar, de, fr, es };
const show = (locale: keyof typeof all = 'en') => {
  mockLocale = locale;
  mockWords = all[locale].account;
  return render(<ConfirmAddressNotice email="guest@example.test" />);
};
const answer = (ok: boolean) => { global.fetch = jest.fn(async () => ({ ok })) as unknown as typeof fetch; };
const realFetch = global.fetch;
afterEach(() => { global.fetch = realFetch; });

it.each(Object.keys(all) as (keyof typeof all)[])('says what to do in %s, and neither that a booking exists nor how many', async (locale) => {
  answer(true);
  const words = all[locale].account.confirmAddress;
  const { container } = show(locale);
  expect(screen.getByText(words.title)).toBeInTheDocument();
  expect(container.textContent).not.toMatch(/\d/);
  fireEvent.click(screen.getByRole('button', { name: words.send }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('guest@example.test'));
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  if (locale !== 'en') expect(Object.values(words)).not.toEqual(expect.arrayContaining([en.account.confirmAddress.title]));
});

it('asks for the password link once per press, for this address', async () => {
  answer(true);
  show();
  const button = screen.getByRole('button');
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(screen.queryByRole('button')).not.toBeInTheDocument());
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith('/api/auth/forgot-password', expect.objectContaining({ body: JSON.stringify({ email: 'guest@example.test', locale: 'en' }) }));
});

it('says so when it could not be sent, and lets the guest try again', async () => {
  answer(false);
  show();
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(en.account.confirmAddress.failed));
  expect(screen.getByRole('button')).toBeEnabled();
});
