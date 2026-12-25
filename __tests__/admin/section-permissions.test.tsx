import { readdirSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { ADMIN_SECTION_PERMISSIONS, adminSectionPermissions } from '@/lib/admin/sectionPermissions';
import { navItems } from '@/components/admin/Sidebar';

let mockPath = '/admin';
let mockHeld: string[] = [];
jest.mock('next/navigation', () => ({ usePathname: () => mockPath, useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));
jest.mock('@/contexts/AdminAuthContext', () => ({
  AdminAuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAdminAuth: () => ({ isAuthenticated: true, isLoading: false, user: { twoFactorEnabled: true }, hasPermission: (permission: string) => mockHeld.includes(permission) }),
}));
jest.mock('@/contexts/SettingsContext', () => ({ SettingsProvider: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/admin/Header', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/admin/Sidebar', () => ({ ...jest.requireActual('@/components/admin/Sidebar'), __esModule: true, default: () => null }));
jest.mock('@/components/ui/AppToaster', () => ({ __esModule: true, default: () => null }));

import AdminClientLayout from '@/app/admin/AdminClientLayout';

const show = (path: string, held: string[]) => {
  mockPath = path;
  mockHeld = held;
  render(<AdminClientLayout><p>the screen</p></AdminClientLayout>);
  return Boolean(screen.queryByText('the screen'));
};

it('names every staff section', () => {
  const sections = readdirSync('app/admin', { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => `/admin/${entry.name}`);
  expect(sections.filter((section) => !(section in ADMIN_SECTION_PERMISSIONS))).toEqual([]);
});

it('agrees with the menu', () => {
  for (const { href, permissions } of navItems) expect([href, adminSectionPermissions(href)]).toEqual([href, permissions]);
});

it.each([['/admin/tours', 'manageTours'], ['/admin/tours/new', 'manageTours'], ['/admin/hero-settings', 'manageContent'], ['/admin/pages/create', 'manageContent'], ['/admin/support-requests/', 'manageBookings'], ['/en/admin/tours', 'manageTours']])('%s is drawn only with %s', (path, permission) => {
  expect(show(path, ['manageDashboard'])).toBe(false);
  expect(screen.getByText('Access restricted')).toBeInTheDocument();
  expect(show(path, [permission])).toBe(true);
});

it('security stays open to every member of staff', () => {
  expect(show('/admin/security', [])).toBe(true);
});
