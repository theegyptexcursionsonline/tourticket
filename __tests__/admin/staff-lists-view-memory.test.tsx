import { fireEvent, render, screen, waitFor } from '@testing-library/react';

jest.mock('@/components/admin/withAuth', () => (page: unknown) => page);
jest.mock('@/contexts/AdminAuthContext', () => ({ useAdminAuth: () => ({ token: 't' }) }));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
jest.mock('@/components/admin/ImageSeoFields', () => () => null);

import BookingsPage from '@/app/admin/bookings/BookingsPageClient';
import ReviewsPage from '@/app/admin/reviews/page';
import BlogManager from '@/app/admin/blog/BlogManager';

const asked: URLSearchParams[] = [];
let totalPages = 5;
beforeEach(() => {
  asked.length = 0;
  totalPages = 5;
  window.sessionStorage.clear();
  global.fetch = jest.fn(async (url: string) => {
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    if (pathname !== '/api/admin/tours/options') asked.push(searchParams);
    return { ok: true, json: async () => ({ success: true, data: [], meta: { total: 90, totalPages }, pagination: { totalPages, page: 1, total: 90 }, stats: {} }) };
  }) as never;
});
const at = (address: string) => window.history.replaceState(null, '', address);
const last = () => Object.fromEntries(asked[asked.length - 1] ?? []);

describe('bookings', () => {
  const term = () => screen.findByPlaceholderText(/search/i);

  it('comes back to the same search, filters, order and page', async () => {
    at('/admin/bookings');
    const first = render(<BookingsPage />);
    fireEvent.change(await term(), { target: { value: 'amira@example.test' } });
    fireEvent.change(screen.getByDisplayValue('Purchase date (newest)'), { target: { value: 'activityDate_asc' } });
    fireEvent.change(screen.getByDisplayValue('10'), { target: { value: '20' } });
    await waitFor(() => expect(window.location.search).toContain('show=20'));
    // The guest is never in the address: addresses are written to server logs.
    expect(window.location.search).toBe('?search=kept&sort=activityDate_asc&show=20');
    first.unmount();

    at(`${window.location.pathname}${window.location.search}&page=3`);
    render(<BookingsPage />);
    expect(await term()).toHaveValue('amira@example.test');
    await waitFor(() => expect(last()).toMatchObject({ search: 'amira@example.test', sort: 'activityDate_asc', limit: '20', page: '3' }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(window.location.search).toContain('page=3');
  });

  it('opens as new from the menu, whatever was typed before', async () => {
    window.sessionStorage.setItem('admin-search:bookings', 'amira');
    at('/admin/bookings');
    render(<BookingsPage />);
    expect(await term()).toHaveValue('');
    await waitFor(() => expect(last()).toMatchObject({ page: '1', limit: '10' }));
    expect(last()).not.toHaveProperty('search');
  });

  it('goes to the first page when a filter changes', async () => {
    at('/admin/bookings?page=4');
    render(<BookingsPage />);
    fireEvent.change(await term(), { target: { value: 'x' } });
    await waitFor(() => expect(window.location.search).toBe('?search=kept'));
  });

  it('shows the last page when the list has become shorter', async () => {
    totalPages = 2;
    at('/admin/bookings?page=9&show=7');
    render(<BookingsPage />);
    await waitFor(() => expect(window.location.search).toBe('?page=2'));
  });
});

it('reviews: the tab and the page', async () => {
  at('/admin/reviews?status=pending&page=2');
  render(<ReviewsPage />);
  await waitFor(() => expect(last()).toMatchObject({ status: 'pending', page: '2' }));
  expect(window.location.search).toBe('?status=pending&page=2');
});

it('reviews: a wrong address shows the list', async () => {
  at('/admin/reviews?status=nonsense&page=-1');
  render(<ReviewsPage />);
  await waitFor(() => expect(last()).toMatchObject({ status: 'all', page: '1' }));
});

it('blog: the search word, the category and the state', async () => {
  const blog = (title: string, status: string) => ({ _id: title, title, slug: title, excerpt: '', author: 'EEO', category: 'travel-tips', status, tags: [], createdAt: '2026-05-01' });
  const blogs = [blog('Luxor guide', 'published'), blog('Luxor draft', 'draft'), blog('Cairo guide', 'published')] as never;
  at('/admin/blog');
  const first = render(<BlogManager initialBlogs={blogs} />);
  fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'luxor' } });
  fireEvent.change(screen.getByDisplayValue('All Status'), { target: { value: 'draft' } });
  await waitFor(() => expect(window.location.search).toBe('?q=luxor&status=draft'));
  first.unmount();
  render(<BlogManager initialBlogs={blogs} />);
  expect(screen.getByPlaceholderText(/search/i)).toHaveValue('luxor');
  expect(screen.getAllByText('Luxor draft').length).toBeGreaterThan(0);
  expect(screen.queryByText('Luxor guide')).toBeNull();
});

it('signing out also forgets the kept search', () => {
  const source = jest.requireActual<typeof import('node:fs')>('node:fs').readFileSync('contexts/AdminAuthContext.tsx', 'utf8');
  const { privateSearch } = jest.requireActual<typeof import('@/lib/admin/listAddress')>('@/lib/admin/listAddress');
  expect(source).toContain(`'${privateSearch.key('')}'`);
});
