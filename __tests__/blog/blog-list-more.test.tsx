import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { strictTranslator } from '@/test-support/blogIntl';

let mockLocale = 'en';
jest.mock('next-intl', () => ({ useLocale: () => mockLocale, useTranslations: (namespace: string) => strictTranslator(mockLocale, namespace) }));
jest.mock('@/i18n/routing', () => ({ Link: ({ children, href, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={href} {...rest}>{children}</a> }));

import BlogClientPage from '@/app/[locale]/blog/BlogClientPage';
import type { BlogCardData } from '@/lib/blog/blogCards';

const card = (n: number): BlogCardData => ({ _id: `p${n}`, slug: `a-${n}`, title: `Article ${n}`, excerpt: '', featuredImage: 'https://example.test/a.jpg', category: 'adventure', featured: false, author: 'T', readTime: 1, views: 0, likes: 0, publishedDateText: '', tags: [] });
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => card(from + i));
const answer = (ok: boolean, body: unknown = {}) => ({ ok, status: ok ? 200 : 500, json: async () => body });
const fetchMock = jest.fn();
beforeEach(() => { mockLocale = 'en'; fetchMock.mockReset(); global.fetch = fetchMock as unknown as typeof fetch; });
const show = (page = 1) => render(<BlogClientPage blogs={range(0, 12)} total={30} page={page} categories={[{ value: 'adventure', count: 14 }]} featuredPosts={[]} />);
const more = () => screen.getByRole('link', { name: /Show more articles|Loading/ });
const titles = () => screen.queryAllByRole('heading', { level: 3 }).filter((node) => /^Article/.test(node.textContent!)).length;

it('adds the next page below, and the button is a real address without code', async () => {
  show();
  expect(more()).toHaveAttribute('href', '/blog/page/2');
  expect(screen.getByText('30 articles')).toBeInTheDocument();
  fetchMock.mockResolvedValueOnce(answer(true, { posts: range(11, 24), total: 30 }));
  fireEvent.click(more());
  await waitFor(() => expect(titles()).toBe(24)); // the one already shown is not repeated
  expect(fetchMock.mock.calls[0][0]).toBe('/api/blog/list?locale=en&page=2');
  fetchMock.mockResolvedValueOnce(answer(true, { posts: range(24, 30), total: 30 }));
  fireEvent.click(more());
  await waitFor(() => expect(titles()).toBe(30));
  expect(screen.queryByRole('link', { name: 'Show more articles' })).toBeNull();
});

it('says when loading failed and asks the same question again', async () => {
  show();
  fetchMock.mockResolvedValueOnce(answer(false));
  fireEvent.click(screen.getByRole('button', { name: /Adventure/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
  fetchMock.mockResolvedValueOnce(answer(true, { posts: [card(3)], total: 1 }));
  fireEvent.click(more());
  await waitFor(() => expect(screen.getByText('1 article')).toBeInTheDocument());
  expect(fetchMock.mock.calls[1][0]).toBe(fetchMock.mock.calls[0][0]);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('a late answer to an earlier search never replaces the newer one', async () => {
  jest.useFakeTimers();
  try {
    show();
    let early: (value: unknown) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { early = resolve; })).mockResolvedValueOnce(answer(true, { posts: [card(7)], total: 1 }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ni' } });
    await act(async () => { jest.advanceTimersByTime(350); });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'nile' } });
    await act(async () => { jest.advanceTimersByTime(350); });
    await act(async () => { early(answer(true, { posts: range(0, 9), total: 9 })); });
    expect(titles()).toBe(1);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    expect(titles()).toBe(12);
  } finally { jest.useRealTimers(); }
});
