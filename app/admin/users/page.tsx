'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import withAuth from '@/components/admin/withAuth';
import { Users, Mail, Calendar, BookOpen, TrendingUp, Activity, UserX, Loader2, Search, X, RefreshCw, MailCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import ConfirmAddressDialog from '@/components/admin/ConfirmAddressDialog';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import type { LucideIcon } from 'lucide-react';

interface User {
  _id: string;
  firstName?: string;
  lastName?: string;
  name?: string;
  email: string;
  createdAt: string;
  bookingCount: number;
  authProvider?: string;
  phone?: string;
  isActive?: boolean;
  deactivatedAt?: string;
  role?: string;
  emailVerified?: boolean;
  isGuestProfile?: boolean;
}

interface UserStats {
  totalUsers: number;
  totalBookings: number;
  activeThisMonth: number;
  averageBookingsPerUser: number;
}

// Legacy machine identifiers and other non-human names are long alphanumeric strings.
const looksLikeUid = (name: string) => /^[a-zA-Z0-9]{20,}$/.test(name.replace(/\s/g, ''));

/** A guest who can sign in and whose address nobody has confirmed. The address itself checks again. */
const awaitsConfirmation = (user: User) =>
  user.role === 'customer' && user.emailVerified !== true && user.isGuestProfile !== true && user.isActive !== false;

const StatCard = ({ icon: Icon, title, value, subtitle, color = "slate" }: {
  icon: LucideIcon;
  title: string;
  value: string | number;
  subtitle?: string;
  color?: string;
}) => (
  <div className="bg-white p-6 rounded-xl shadow-lg hover:shadow-xl transition-all duration-300 transform hover:-translate-y-1">
    <div className="flex items-center justify-between">
      <div>
        <p className="text-slate-500 text-sm font-medium mb-1">{title}</p>
        <p className="text-2xl font-bold text-slate-800">{value}</p>
        {subtitle && <p className="text-slate-400 text-xs mt-1">{subtitle}</p>}
      </div>
      <div className={`p-3 rounded-lg ${color === 'red' ? 'bg-red-100' : 'bg-slate-100'}`}>
        <Icon className={`h-6 w-6 ${color === 'red' ? 'text-red-600' : 'text-slate-600'}`} />
      </div>
    </div>
  </div>
);

const UsersPage = () => {
  const [users, setUsers] = useState<User[]>([]);
  const [stats, setStats] = useState<UserStats>({
    totalUsers: 0,
    totalBookings: 0,
    activeThisMonth: 0,
    averageBookingsPerUser: 0
  });
  const [isLoading, setIsLoading] = useState(true);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirming, setConfirming] = useState<User | null>(null);
  const { token } = useAdminAuth();

  const computeStats = useCallback((data: User[]): UserStats => {
    const totalUsers = data.length;
    const totalBookings = data.reduce((sum, user) => sum + user.bookingCount, 0);
    const currentMonth = new Date().getMonth();
    const currentYear = new Date().getFullYear();
    const activeThisMonth = data.filter((user) => {
      const userDate = new Date(user.createdAt);
      return userDate.getMonth() === currentMonth && userDate.getFullYear() === currentYear;
    }).length;
    const averageBookingsPerUser = totalUsers > 0 ? Math.round((totalBookings / totalUsers) * 10) / 10 : 0;
    return { totalUsers, totalBookings, activeThisMonth, averageBookingsPerUser };
  }, []);

  const fetchUsers = useCallback(async () => {
    if (!token) return;
    setIsLoading(true);
    try {
      const response = await fetch('/api/admin/users', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (!response.ok) {
        throw new Error('Failed to fetch users');
      }
      const data = await response.json();
      setUsers(data);
      setStats(computeStats(data));
    } catch (err) {
      setError((err as Error).message);
      toast.error('Failed to load users');
    } finally {
      setIsLoading(false);
    }
  }, [computeStats, token]);

  useEffect(() => {
    if (token) {
      const timeoutId = window.setTimeout(() => void fetchUsers(), 0);
      return () => window.clearTimeout(timeoutId);
    }
  }, [fetchUsers, token]);

  const getUserDisplayName = (user: User) => {
    // Prefer firstName + lastName
    if (user.firstName && user.lastName) return `${user.firstName} ${user.lastName}`;
    if (user.firstName) return user.firstName;
    // Use name only if it does not look like a legacy machine identifier.
    if (user.name && !looksLikeUid(user.name)) return user.name;
    // Fallback to email prefix
    return user.email.split('@')[0];
  };

  const getAuthBadge = (provider?: string) => {
    switch (provider) {
      case 'google':
        return { label: 'Legacy identity', className: 'bg-slate-50 text-slate-600 border-slate-200' };
      case 'firebase':
        return { label: 'Legacy identity', className: 'bg-slate-50 text-slate-600 border-slate-200' };
      case 'jwt':
        return { label: 'Email', className: 'bg-green-50 text-green-700 border-green-200' };
      default:
        return { label: 'Email', className: 'bg-slate-50 text-slate-600 border-slate-200' };
    }
  };

  // Filter users based on search query
  const filteredUsers = useMemo(() => {
    if (!searchQuery.trim()) return users;
    const q = searchQuery.toLowerCase();
    return users.filter((user) => {
      const name = getUserDisplayName(user).toLowerCase();
      const email = user.email.toLowerCase();
      const id = user._id.toLowerCase();
      return name.includes(q) || email.includes(q) || id.includes(q);
    });
  }, [users, searchQuery]);

  const closeConfirming = useCallback(() => setConfirming(null), []);

  const handleDeactivateUser = async (userId: string, userEmail: string) => {
    const userName = users.find(u => u._id === userId);
    const displayName = userName ? getUserDisplayName(userName) : userEmail;

    const confirmMessage = `Deactivate this user?\n\nName: ${displayName}\nEmail: ${userEmail}\n\nThey will lose access immediately. Bookings, receipts, and review history will be preserved.`;

    if (!confirm(confirmMessage)) {
      return;
    }

    setDeletingUserId(userId);

    try {
      if (!token) {
        toast.error('Missing admin token');
        return;
      }

      const response = await fetch(`/api/admin/users/${userId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to deactivate user');
      }

      if (data.success) {
        toast.success(`User "${displayName}" deactivated; booking records were preserved`);
        const updatedUsers = users.map(user => user._id === userId
          ? { ...user, isActive: false, deactivatedAt: data.data?.deactivatedAt }
          : user);
        setUsers(updatedUsers);
        setStats(computeStats(updatedUsers));
      } else {
        throw new Error(data.error || 'Failed to deactivate user');
      }
    } catch (err) {
      console.error('Deactivate user error:', err);
      toast.error((err as Error).message || 'Failed to deactivate user');
    } finally {
      setDeletingUserId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="p-6 animate-pulse">
        <div className="flex items-center mb-8">
          <div className="h-8 w-8 bg-slate-200 rounded mr-3" />
          <div className="h-8 w-64 bg-slate-200 rounded" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="bg-white p-6 rounded-xl shadow-lg">
              <div className="h-12 w-12 bg-slate-200 rounded-lg mb-4" />
              <div className="h-6 w-16 bg-slate-200 rounded mb-2" />
              <div className="h-4 w-24 bg-slate-200 rounded" />
            </div>
          ))}
        </div>

        <div className="bg-white rounded-xl shadow-lg p-6">
          <div className="space-y-4">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="flex items-center space-x-4 p-4">
                <div className="h-10 w-10 bg-slate-200 rounded-full" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-32 bg-slate-200 rounded" />
                  <div className="h-3 w-48 bg-slate-200 rounded" />
                </div>
                <div className="h-4 w-20 bg-slate-200 rounded" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6">
        <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-center">
          <div className="text-red-600 text-lg font-semibold mb-2">Error Loading Users</div>
          <p className="text-red-500">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 bg-slate-50 min-h-screen">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div className="flex items-center">
          <div className="p-2 bg-slate-100 rounded-lg mr-4">
            <Users className="h-8 w-8 text-slate-600" />
          </div>
          <div>
            <h1 className="text-3xl font-extrabold text-slate-800">User Management</h1>
            <p className="text-slate-500 mt-1">Manage and monitor your platform users</p>
          </div>
        </div>
        <button
          onClick={fetchUsers}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard
          icon={Users}
          title="Total Users"
          value={stats.totalUsers}
          subtitle="Registered accounts"
        />
        <StatCard
          icon={BookOpen}
          title="Total Bookings"
          value={stats.totalBookings}
          subtitle="All-time bookings"
          color="red"
        />
        <StatCard
          icon={TrendingUp}
          title="New This Month"
          value={stats.activeThisMonth}
          subtitle="Monthly growth"
        />
        <StatCard
          icon={Activity}
          title="Avg. Bookings/User"
          value={stats.averageBookingsPerUser}
          subtitle="Per user metric"
        />
      </div>

      {/* Users List */}
      <div className="bg-white rounded-xl shadow-lg overflow-hidden">
        {/* Header with search */}
        <div className="px-6 py-4 border-b border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-800">All Users</h2>
              <p className="text-slate-500 text-sm">
                {searchQuery
                  ? `${filteredUsers.length} of ${users.length} users`
                  : `${users.length} registered users`}
              </p>
            </div>
            {/* Search Box */}
            <div className="relative w-full sm:w-80">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search by name, email, or ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-400 focus:border-transparent bg-slate-50 placeholder-slate-400"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        {filteredUsers.length === 0 ? (
          <div className="text-center py-16">
            <div className="mx-auto w-24 h-24 bg-slate-100 rounded-full flex items-center justify-center mb-4">
              {searchQuery ? (
                <Search className="h-12 w-12 text-slate-400" />
              ) : (
                <Users className="h-12 w-12 text-slate-400" />
              )}
            </div>
            <h3 className="text-lg font-semibold text-slate-600 mb-2">
              {searchQuery ? 'No Users Found' : 'No Users Yet'}
            </h3>
            <p className="text-slate-400">
              {searchQuery
                ? `No users matching "${searchQuery}"`
                : 'No users have registered on your platform yet.'}
            </p>
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="mt-4 text-sm text-slate-600 underline hover:text-slate-800"
              >
                Clear search
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                    User
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                    Contact
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                    Joined
                  </th>
                  <th className="px-6 py-3 text-center text-xs font-medium text-slate-500 uppercase tracking-wider">
                    Bookings
                  </th>
                  <th className="px-6 py-3 text-center text-xs font-medium text-slate-500 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-slate-200">
                {filteredUsers.map((user) => {
                  const displayName = getUserDisplayName(user);
                  const initial = displayName.charAt(0).toUpperCase();
                  const authBadge = getAuthBadge(user.authProvider);

                  return (
                    <tr key={user._id} className="hover:bg-slate-50 transition-colors duration-200">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center">
                          <div className="w-10 h-10 bg-gradient-to-br from-slate-400 to-slate-600 rounded-full flex items-center justify-center text-white font-semibold text-sm mr-3 flex-shrink-0">
                            {initial}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 truncate max-w-[200px]">
                              {displayName}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-xs text-slate-400">ID: {user._id.slice(-6)}</span>
                              <span className={`inline-flex text-[10px] font-medium px-1.5 py-0.5 rounded border ${authBadge.className}`}>
                                {authBadge.label}
                              </span>
                              {user.isActive === false && (
                                <span className="inline-flex text-[10px] font-medium px-1.5 py-0.5 rounded border border-slate-300 bg-slate-100 text-slate-600">
                                  Inactive
                                </span>
                              )}
                            </div>
                            {awaitsConfirmation(user) && (
                              <button
                                type="button"
                                onClick={() => setConfirming(user)}
                                aria-label={`Address not confirmed: confirm it for ${displayName}`}
                                className="mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-lg text-sm font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900 sm:min-h-8"
                              >
                                <MailCheck className="h-4 w-4" aria-hidden="true" />
                                Address not confirmed
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center text-slate-600">
                          <Mail className="h-4 w-4 mr-2 text-slate-400 flex-shrink-0" />
                          <span className="text-sm truncate max-w-[200px]">{user.email}</span>
                        </div>
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center text-slate-600">
                          <Calendar className="h-4 w-4 mr-2 text-slate-400 flex-shrink-0" />
                          <span className="text-sm">
                            {new Date(user.createdAt).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric'
                            })}
                          </span>
                        </div>
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap text-center">
                        <div className="inline-flex items-center px-3 py-1 rounded-full bg-slate-100">
                          <BookOpen className="h-4 w-4 mr-1 text-slate-500" />
                          <span className="text-sm font-semibold text-slate-700">
                            {user.bookingCount}
                          </span>
                        </div>
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap text-center">
                        <button
                          onClick={() => handleDeactivateUser(user._id, user.email)}
                          disabled={deletingUserId === user._id || user.isActive === false}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-red-600 hover:text-white hover:bg-red-600 border border-red-300 hover:border-red-600 rounded-lg transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                          title={user.isActive === false ? 'User is inactive' : 'Deactivate user'}
                        >
                          {deletingUserId === user._id ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              <span>Deactivating...</span>
                            </>
                          ) : (
                            <>
                              <UserX className="h-4 w-4" />
                              <span>{user.isActive === false ? 'Inactive' : 'Deactivate'}</span>
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {confirming && (
        <ConfirmAddressDialog
          userId={confirming._id}
          name={getUserDisplayName(confirming)}
          email={confirming.email}
          headers={{ Authorization: `Bearer ${token}` }}
          onClose={closeConfirming}
          onConfirmed={(message) => {
            toast.success(message);
            setUsers((all) => all.map((user) => (user._id === confirming._id ? { ...user, emailVerified: true } : user)));
            closeConfirming();
          }}
        />
      )}
    </div>
  );
};

export default withAuth(UsersPage, { permissions: ['manageUsers'] });
