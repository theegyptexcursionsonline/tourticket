import type { AdminPermission } from '@/lib/constants/adminPermissions';

/**
 * What each staff section needs. The staff layout asks here before it draws a
 * screen, so a section reached by typing its address says "Access restricted"
 * instead of an empty form or an error. The addresses behind the screens check
 * for themselves; this only decides what is drawn.
 */
export const ADMIN_SECTION_PERMISSIONS: Record<string, AdminPermission[]> = {
  '/admin/attraction-pages': ['manageContent'],
  '/admin/audit': ['manageAudit'],
  '/admin/availability': ['manageTours'],
  '/admin/blog': ['manageContent'],
  '/admin/bookings': ['manageBookings'],
  '/admin/categories': ['manageContent'],
  '/admin/checkout-settings': ['managePayments'],
  '/admin/destinations': ['manageContent'],
  '/admin/discounts': ['manageDiscounts'],
  '/admin/hero-settings': ['manageContent'],
  '/admin/manifests': ['manageBookings'],
  '/admin/pages': ['manageContent'],
  '/admin/reports': ['manageReports'],
  '/admin/reviews': ['manageContent'],
  '/admin/security': [],
  '/admin/sign-in': [],
  '/admin/special-offers': ['manageTours'],
  '/admin/support-requests': ['manageBookings'],
  '/admin/team': ['manageUsers'],
  '/admin/tours': ['manageTours'],
  '/admin/users': ['manageUsers'],
};

export function adminSectionPermissions(pathname: string | null | undefined): AdminPermission[] {
  const path = (pathname || '').replace(/^\/(?:en|ar|de|fr|es)(?=\/admin(?:\/|$))/, '').replace(/\/+$/, '');
  if (path === '/admin') return ['manageDashboard'];
  const section = path.split('/').slice(0, 3).join('/');
  return ADMIN_SECTION_PERMISSIONS[section] ?? [];
}
