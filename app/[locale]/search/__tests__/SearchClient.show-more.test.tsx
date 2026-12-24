import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

let mockParams = new URLSearchParams('');
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: mockReplace }), usePathname: () => '/ar/search', useSearchParams: () => mockParams }));
jest.mock('next-intl', () => ({
  useLocale: () => 'ar',
  useTranslations: () => (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key),
}));
jest.mock('@/components/Header', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/Footer', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/user/TourCard', () => ({ __esModule: true, default: ({ tour }: { tour: { title: string } }) => <article>{tour.title}</article> }));

import SearchClient from '../SearchClient';

const TOTAL = 50;
const catalogue = Array.from({ length: TOTAL }, (_, n) => ({ _id: `t${n}`, title: `Tour ${n}` }));
const asked: URLSearchParams[] = [];
let fail = false;

beforeEach(() => {
  asked.length = 0;
  fail = false;
  mockParams = new URLSearchParams('');
  mockReplace.mockClear();
  window.history.replaceState(null, '', '/ar/search');
  global.fetch = jest.fn(async (url: RequestInfo | URL) => {
    const params = new URL(String(url), 'https://example.test').searchParams;
    asked.push(params);
    if (fail) return { ok: false, status: 500 } as Response;
    const page = Number(params.get('page')); const limit = Number(params.get('limit'));
    return { ok: true, json: async () => ({ tours: catalogue.slice((page - 1) * limit, page * limit), pagination: { total: TOTAL } }) } as Response;
  }) as unknown as typeof fetch;
});

const cards = () => screen.queryAllByRole('article').length;

it('shows more until the last tour, says how many there are, and keeps the place in the link', async () => {
  render(<SearchClient initialTours={[]} categories={[]} destinations={[]} />);
  await waitFor(() => expect(cards()).toBe(24));
  expect(asked[0].get('locale')).toBe('ar');
  expect(mockReplace).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('"shown":24,"total":50');
  fireEvent.click(screen.getByText('showMore'));
  await waitFor(() => expect(cards()).toBe(48));
  fireEvent.click(screen.getByText('showMore'));
  await waitFor(() => expect(cards()).toBe(50));
  expect(screen.queryByText('showMore')).not.toBeInTheDocument();
  expect(window.location.search).toBe('?sortBy=relevance&page=3');
});

it('reopens a long list where it was left', async () => {
  mockParams = new URLSearchParams('sortBy=relevance&page=2');
  render(<SearchClient initialTours={[]} categories={[]} destinations={[]} />);
  await waitFor(() => expect(cards()).toBe(48));
  expect(asked).toHaveLength(1);
  expect(asked[0].get('limit')).toBe('48');
  expect(mockReplace).not.toHaveBeenCalled();
});

it('a failed "show more" keeps the list and can be tried again', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  render(<SearchClient initialTours={[]} categories={[]} destinations={[]} />);
  await waitFor(() => expect(cards()).toBe(24));
  fail = true;
  fireEvent.click(screen.getByText('showMore'));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(cards()).toBe(24);
  fail = false;
  fireEvent.click(screen.getByText('showMore'));
  await waitFor(() => expect(cards()).toBe(48));
});

it('searches once where the price slider rests, on the same slider throughout', async () => {
  jest.useFakeTimers();
  render(<SearchClient initialTours={[]} categories={[]} destinations={[]} hasRatings />);
  await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  const slider = screen.getByRole('slider');
  for (const value of ['400', '300', '200']) fireEvent.change(screen.getByRole('slider'), { target: { value } });
  expect(screen.getByRole('slider')).toBe(slider);
  await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  expect(asked).toHaveLength(2);
  expect(asked[1].get('maxPrice')).toBe('200');
  jest.useRealTimers();
});

it('offers no score filter when no tour has a score reviews back', async () => {
  render(<SearchClient initialTours={[]} categories={[]} destinations={[]} />);
  await waitFor(() => expect(cards()).toBe(24));
  expect(screen.queryByText('rating')).not.toBeInTheDocument();
  expect(screen.queryByText('sortOptions.rating')).not.toBeInTheDocument();
});

it('keeps the letters typed while its own address change is still arriving', async () => {
  jest.useFakeTimers();
  const page = () => <SearchClient initialTours={[]} categories={[]} destinations={[]} />;
  const { rerender } = render(page());
  await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  const type = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });
  type('cairo');
  await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  const address = String(mockReplace.mock.calls.at(-1)?.[0]);
  expect(address).toContain('q=cairo');
  type('cairo pyr');
  mockParams = new URLSearchParams(address.split('?')[1]);
  await act(async () => { rerender(page()); });
  await act(async () => { await jest.advanceTimersByTimeAsync(10); });
  expect(screen.getByRole('textbox')).toHaveValue('cairo pyr');
  // The visitor's own Back still brings the older search with it.
  mockParams = new URLSearchParams('q=luxor&sortBy=relevance');
  await act(async () => { rerender(page()); });
  await act(async () => { await jest.advanceTimersByTimeAsync(10); });
  expect(screen.getByRole('textbox')).toHaveValue('luxor');
  jest.useRealTimers();
});
