/**
 * #3343, 28 Dec 2026: a staff screen whose data could not be read showed an empty list, a zero or a
 * blank form. Two could do harm: the internal links could be saved empty over the real ones, and the
 * availability calendar drew an unread month as one without a closed day.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

jest.mock('@/components/admin/withAuth', () => (page: unknown) => page);
const mockAuth = { token: 'staff', user: { id: 'one', firstName: 'Quality' }, hasPermission: () => true, logout: jest.fn(), refreshUser: jest.fn() };
jest.mock('@/contexts/AdminAuthContext', () => ({ useAdminAuth: () => mockAuth }));
jest.mock('next/navigation', () => {
  const router = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), refresh: jest.fn() };
  return { useRouter: () => router, usePathname: () => '/admin', useParams: () => ({ slug: 'nile', reference: 'EEO-1' }), useSearchParams: () => new URLSearchParams() };
});
jest.mock('next/dynamic', () => () => () => null);
jest.mock('react-hot-toast', () => ({ __esModule: true, default: Object.assign(jest.fn(), { error: jest.fn(), success: jest.fn(), loading: jest.fn(), promise: jest.fn() }) }));

import SpecialOffers from '@/app/admin/special-offers/page';
import Pages from '@/app/admin/pages/page';
import InternalLinks from '@/app/admin/pages/internal-links/page';
import Discounts from '@/app/admin/discounts/page';
import Hero from '@/app/admin/hero-settings/page';
import Reports from '@/app/admin/reports/page';
import Reviews from '@/app/admin/reviews/page';
import Security from '@/app/admin/security/page';
import Team from '@/app/admin/team/page';
import Users from '@/app/admin/users/page';
import Tours from '@/app/admin/tours/page';
import Availability from '@/app/admin/availability/page';
import Manifests from '@/app/admin/manifests/page';
import CreateBooking from '@/app/admin/bookings/create/page';
import Dashboard from '@/app/admin/AdminDashboardClient';
import EditTour from '@/app/admin/tours/edit/[slug]/page';
import CategoryForm from '@/components/admin/CategoryForm';
import AttractionPageForm from '@/components/admin/AttractionPageForm';
import BookingCheckClient from '@/app/[locale]/booking/verify/[reference]/BookingCheckClient';
import pageTexts from '@/content/pages/en.json';

const failure = { ok: false, status: 500, json: async () => ({ success: false, error: 'No connection' }) };
let answer: (url: string) => unknown;
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  answer = () => failure;
  global.fetch = jest.fn(async (url: unknown) => answer(String(url))) as never;
});
afterEach(() => jest.restoreAllMocks());

const cases: Array<[string, React.ReactElement, RegExp, RegExp]> = [
  ['special offers', <SpecialOffers key="1" />, /The special offers could not be loaded/, /No offers found/],
  ['pages', <Pages key="2" />, /The pages could not be loaded/, /No pages found/],
  ['internal links', <InternalLinks key="3" />, /The internal links could not be loaded/, /Save changes|Add link group/],
  ['discounts', <Discounts key="4" />, /The discount codes could not be loaded/, /No discount codes yet/],
  ['hero settings', <Hero key="5" />, /The hero settings could not be loaded/, /Save/],
  ['reports', <Reports key="6" />, /The reports could not be loaded/, /No report data/],
  ['reviews', <Reviews key="7" />, /The reviews could not be loaded/, /No customer reviews/],
  ['own security', <Security key="8" />, /Your security settings could not be loaded/, /Two-step verification is required/],
  ['team', <Team key="9" />, /The team could not be loaded/, /Invite your first teammate|0 total/],
  ['users', <Users key="10" />, /The users could not be loaded/, /No users have registered/],
  ['tours', <Tours key="11" />, /The tours could not be loaded/, /No tours found/],
  ['dashboard', <Dashboard key="12" />, /The dashboard could not be loaded/, /No Data Available/],
  ['tour editor', <EditTour key="13" />, /This tour could not be loaded/, /Tour Not Found/],
  ['category editor', <CategoryForm key="14" categoryId="c1" />, /This category could not be loaded/, /Save|Update Category/],
  ['page editor', <AttractionPageForm key="15" pageId="p1" />, /This page could not be loaded/, /Save|Update Page/],
  ['tours in a new booking', <CreateBooking key="16" />, /The list of tours could not be loaded/, /Never shown/],
  ['tours in the manifest', <Manifests key="17" />, /The tour list could not be loaded/, /Never shown/],
  ['tours in availability', <Availability key="18" />, /The list of tours could not be loaded/, /Never shown/],
];

it.each(cases)('%s: a failed read says so, shows nothing in its place, and can be tried again', async (_name, page, says, never) => {
  render(page);
  await screen.findAllByText(says, undefined, { timeout: 4000 });
  expect(document.body.textContent).not.toMatch(never);
  const before = (global.fetch as jest.Mock).mock.calls.length;
  await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /Try again/ })[0]); });
  await waitFor(() => expect((global.fetch as jest.Mock).mock.calls.length).toBeGreaterThan(before));
});

it('after a second, good read the notice is gone and the list is there', async () => {
  render(<Discounts />);
  await screen.findByText(/The discount codes could not be loaded/);
  answer = () => ({ ok: true, status: 200, json: async () => ({ success: true, data: [] }) });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Try again/ })); });
  await screen.findByText('No discount codes yet');
  expect(screen.queryByText(/could not be loaded/)).toBeNull();
});

it('availability: a month that could not be read is never drawn as one without a closed day', async () => {
  answer = (url) => (url.includes('/tours/options')
    ? { ok: true, status: 200, json: async () => ({ success: true, data: [{ id: 't1', title: 'Nile trip' }] }) }
    : failure);
  render(<Availability />);
  await screen.findByText(/The days of this month could not be loaded/);
  // Not one day is drawn: an open-looking day could be sold.
  expect(screen.queryByText('Mon')).toBeNull();
  expect(screen.queryByText('15')).toBeNull();
  answer = () => ({ ok: true, status: 200, json: async () => ({ success: true, data: [] }) });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Try again/ })); });
  await waitFor(() => expect(screen.queryByText(/could not be loaded/)).toBeNull());
  expect(screen.getByText('Mon')).toBeInTheDocument();
  expect(screen.getByText('15')).toBeInTheDocument();
});

it('a booking is "not found" only when the answer says so', async () => {
  const first = render(<BookingCheckClient reference="EEO-1" text={pageTexts.check} />);
  await screen.findByText('Could Not Check This Booking');
  expect(document.body.textContent).not.toMatch(/Not Found/i);
  answer = () => ({ ok: false, status: 404, json: async () => ({}) });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Try again/ })); });
  await screen.findByText('Booking Not Found');
  expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull();
  first.unmount();
});

it('"Revoke access" double-clicked sends once: the second click must not give the access back', async () => {
  const member = { _id: 'm1', firstName: 'Sara', lastName: 'Q', email: 's@example.com', role: 'operations', permissions: ['manageTours'], isActive: true };
  const sent: string[] = [];
  let done: () => void = () => undefined;
  global.fetch = jest.fn((url: string, init?: RequestInit) => {
    if (!init?.method) return Promise.resolve({ ok: true, status: 200, json: async () => ({ data: [member] }), text: async () => JSON.stringify({ data: [member] }), headers: new Headers({ 'content-type': 'application/json' }) });
    sent.push(String(init.body));
    return new Promise((resolve) => { done = () => resolve({ ok: true, status: 200, json: async () => ({}) }); });
  }) as never;
  render(<Team />);
  const button = (await screen.findByTitle('Temporarily revoke access')) as HTMLButtonElement;
  await act(async () => { fireEvent.click(button); });
  await act(async () => { fireEvent.click(button); });
  expect(sent).toEqual(['{"isActive":false}']);
  expect(button).toBeDisabled();
  await act(async () => { done(); });
  // Answered: now giving it back is a press of its own.
  await act(async () => { fireEvent.click(screen.getByTitle('Restore access')); });
  expect(sent).toEqual(['{"isActive":false}', '{"isActive":true}']);
});
