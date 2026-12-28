import { render, screen, waitFor } from '@testing-library/react';

let mockUser = { id: 'one' };
let mockMay: string[] = [];
jest.mock('@/components/admin/withAuth', () => (page: unknown) => page);
jest.mock('@/contexts/AdminAuthContext', () => ({ useAdminAuth: () => ({ user: mockUser, hasPermission: (permission: string) => mockMay.includes(permission) }) }));
jest.mock('next/dynamic', () => () => () => null);

import AdminDashboard from '@/app/admin/AdminDashboardClient';

const counts = { totalBookings: 20, totalTours: 12, totalUsers: 2, recentBookingsCount: 0 };
const guests = [{ id: 'b1', text: 'New booking for "Nile Cruise" by Amira Hassan' }];
let answer: Promise<unknown>;
const gives = (data: unknown) => { answer = Promise.resolve({ ok: true, json: async () => ({ success: true, data }) }); };
beforeEach(() => {
  localStorage.clear();
  mockUser = { id: 'one' };
  mockMay = [];
  global.fetch = jest.fn(() => answer) as never;
});

it('leaves the money cards out when the answer has no money', async () => {
  gives({ ...counts, recentActivities: [{ id: 'b1', text: 'New booking for "Nile Cruise"' }] });
  render(<AdminDashboard />);
  await screen.findByText('New booking for "Nile Cruise"');
  expect(screen.queryByText('Total Revenue')).toBeNull();
  expect(screen.queryByText('Revenue Analytics')).toBeNull();
  expect(screen.getByText('Total Bookings')).toBeInTheDocument();
});

it('keeps no guest in the browser, and shows nothing of one colleague to the next', async () => {
  localStorage.setItem('admin-dashboard-cache:main', JSON.stringify({ stats: { ...counts, totalRevenue: 900, recentActivities: guests } }));
  gives({ ...counts, totalRevenue: 900, recentActivities: guests, monthlyRevenue: [] });
  const first = render(<AdminDashboard />);
  await screen.findByText(/Amira Hassan/);
  expect(screen.getByText('Total Revenue')).toBeInTheDocument();
  await waitFor(() => expect(Object.keys(localStorage)).toEqual(['admin-dashboard-cache:v2:one']));
  expect(JSON.stringify(localStorage)).not.toMatch(/Amira/);
  first.unmount();

  // The same computer, the next colleague, before any answer has come.
  mockUser = { id: 'two' };
  answer = new Promise(() => undefined);
  const second = render(<AdminDashboard />);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(document.body.textContent).not.toMatch(/Revenue|900|Amira/);
  second.unmount();

  // The first one again: the figures at once, the guests with the answer.
  mockUser = { id: 'one' };
  render(<AdminDashboard />);
  expect(await screen.findByText('Total Revenue')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Loading the latest bookings');
});

it('says how long ago each booking came', async () => {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  gives({ ...counts, recentActivities: [
    { id: 'b1', text: 'First', createdAt: ago(0) }, { id: 'b2', text: 'Second', createdAt: ago(3 * 60 + 5) },
    { id: 'b3', text: 'Third', createdAt: '2026-01-05T09:00:00.000Z' }, { id: 'b4', text: 'Unknown day' },
  ] });
  render(<AdminDashboard />);
  await screen.findByText('First');
  expect([...document.querySelectorAll('time')].map((time) => time.textContent)).toEqual(['Just now', '3 hours ago', '5 Jan 2026']);
});

it.each([
  [[], []],
  [['manageBookings'], ['/admin/bookings']],
  [['manageTours'], ['/admin/tours/new', '/admin/tours']],
  [['manageContent', 'manageBookings'], ['/admin/bookings', '/admin/blog']],
  [['manageBookings', 'manageTours', 'manageContent'], ['/admin/tours/new', '/admin/bookings', '/admin/tours', '/admin/blog']],
])('with %j offers only %j', async (may, links) => {
  mockMay = may;
  gives({ ...counts, recentActivities: [] });
  render(<AdminDashboard />);
  await screen.findByText('Total Bookings');
  expect(screen.queryAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(links);
  expect(Boolean(screen.queryByText('Quick Actions'))).toBe(links.length > 0);
});
