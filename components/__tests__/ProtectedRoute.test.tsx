import { render, screen, waitFor } from '@testing-library/react';
import ProtectedRoute from '@/components/ProtectedRoute';

const replace = jest.fn();
let pathname = '/user/bookings';
let authState = {
  user: null as null | { id: string },
  isLoading: false,
  isAuthenticated: false,
  sessionChecked: true as boolean,
};

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => pathname,
}));

let mockLocale = 'en';
jest.mock('next-intl', () => ({ useLocale: () => mockLocale, useTranslations: () => (key: string) => key }));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => authState,
}));

describe('ProtectedRoute', () => {
  beforeEach(() => {
    replace.mockClear();
    pathname = '/user/bookings';
    window.history.replaceState(null, '', '/user/bookings');
    authState = { user: null, isLoading: false, isAuthenticated: false, sessionChecked: true };
  });

  it('preserves the protected destination when sending a signed-out customer to login', async () => {
    render(<ProtectedRoute><div>Private bookings</div></ProtectedRoute>);

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith('/login?redirect=%2Fuser%2Fbookings');
    });
    expect(screen.queryByText('Private bookings')).not.toBeInTheDocument();
  });

  it('preserves the protected destination query as part of the same-site return path', async () => {
    pathname = '/user/bookings';
    window.history.replaceState(null, '', '/user/bookings?page=2&status=confirmed');

    render(<ProtectedRoute><div>Private bookings</div></ProtectedRoute>);

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith(
        '/login?redirect=%2Fuser%2Fbookings%3Fpage%3D2%26status%3Dconfirmed',
      );
    });
  });

  it('keeps the visitor on the sign-in page of the same language', async () => {
    mockLocale = 'ar';
    pathname = '/ar/user/bookings';
    window.history.replaceState(null, '', '/ar/user/bookings');
    render(<ProtectedRoute><div>Private bookings</div></ProtectedRoute>);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/ar/login?redirect=%2Far%2Fuser%2Fbookings'));
    mockLocale = 'en';
  });

  it('waits for the session answer before calling anyone signed out', async () => {
    authState = { user: null, isLoading: false, isAuthenticated: false, sessionChecked: false };
    const { rerender } = render(<ProtectedRoute><div>Private bookings</div></ProtectedRoute>);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(replace).not.toHaveBeenCalled();
    authState = { user: { id: 'eeo-qa-user' }, isLoading: false, isAuthenticated: true, sessionChecked: true };
    rerender(<ProtectedRoute><div>Private bookings</div></ProtectedRoute>);
    expect(screen.getByText('Private bookings')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('renders authenticated content without redirecting', () => {
    authState = {
      user: { id: 'eeo-qa-user' },
      isLoading: false,
      isAuthenticated: true, sessionChecked: true,
    };

    render(<ProtectedRoute><div>Private bookings</div></ProtectedRoute>);

    expect(screen.getByText('Private bookings')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('shows the supplied fallback while authentication is loading', () => {
    authState = { user: null, isLoading: true, isAuthenticated: false, sessionChecked: true };

    render(
      <ProtectedRoute fallback={<div>Checking session</div>}>
        <div>Private bookings</div>
      </ProtectedRoute>,
    );

    expect(screen.getByText('Checking session')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });
});
