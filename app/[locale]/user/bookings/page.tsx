'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';
import Image from 'next/image';
import { Calendar, Clock, Users, MapPin, AlertTriangle, ChevronRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { bookingDay, partyLine } from '@/lib/i18n/accountFormat';
import ConfirmAddressNotice from '@/components/account/ConfirmAddressNotice';

interface Booking {
  _id: string;
  tour: {
    _id: string;
    title: string;
    slug: string;
    image: string;
    duration: string;
    rating?: number;
    destination?: {
      name: string;
    };
  } | null;
  bookingDate: string;
  bookingTime: string;
  participants: number;
  totalPrice: number;
  status: 'Confirmed' | 'Pending' | 'Completed' | 'Cancelled' | 'Refunded' | 'Partial_Refund';
  createdAt: string;
  adultGuests?: number;
  childGuests?: number;
  infantGuests?: number;
}

// Safe toFixed helper - handles undefined/null/NaN values
const safeToFixed = (value: number | undefined | null, digits = 2): string => {
  if (value === undefined || value === null || isNaN(Number(value))) return (0).toFixed(digits);
  return Number(value).toFixed(digits);
};

const PAGE_SIZE = 20;
const SHORT_DAY = { month: 'short', day: 'numeric', year: 'numeric' } as const;

const BookingCard = ({ booking }: { booking: Booking }) => {
  const router = useRouter();
  const t = useTranslations('account');
  const locale = useLocale();

  // Handle deleted tours
  if (!booking.tour) {
    return (
      <div className="bg-white rounded-2xl shadow-sm border border-red-200 overflow-hidden p-6">
        <div className="flex items-center gap-3 text-red-600">
          <AlertTriangle size={24} />
          <div>
            <h3 className="font-semibold">{t('tourGoneTitle')}</h3>
            <p className="text-sm text-red-500">{t('tourGoneText')}</p>
            <p className="text-xs text-slate-500 mt-2">{t('bookingId', { id: booking._id })}</p>
            <div className="mt-3 flex items-center gap-4">
              <span className="text-sm text-slate-600">
                {t('bookedOnDate', { date: bookingDay(booking.createdAt, locale, SHORT_DAY) })}
              </span>
              <span className="text-sm font-semibold text-slate-900">
                ${safeToFixed(booking.totalPrice)}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'Confirmed':
        return 'bg-green-100 text-green-800 border-green-200';
      case 'Pending':
        return 'bg-yellow-100 text-yellow-800 border-yellow-200';
      case 'Completed':
        return 'bg-indigo-100 text-indigo-800 border-indigo-200';
      case 'Cancelled':
        return 'bg-red-100 text-red-800 border-red-200';
      case 'Refunded':
      case 'Partial_Refund':
        return 'bg-blue-100 text-blue-800 border-blue-200';
      default:
        return 'bg-gray-100 text-gray-800 border-gray-200';
    }
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden hover:shadow-md transition-shadow">
      <div className="flex flex-col sm:flex-row">
        {/* Tour Image */}
        <div className="relative w-full h-48 sm:w-64 sm:h-40 flex-shrink-0">
          <Image
            src={booking.tour.image || '/bg.png'}
            alt={booking.tour.title}
            fill
            className="object-cover"
          />
          <div className={`absolute top-3 end-3 px-3 py-1 rounded-full text-xs font-semibold border ${getStatusColor(booking.status)}`}>
            {t(`status.${booking.status}`)}
          </div>
        </div>

        {/* Booking Details */}
        <div className="min-w-0 flex-1 p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div className="flex-1 min-w-0">
              <h3 className="text-lg font-bold text-slate-900 mb-1 truncate">
                {booking.tour.title}
              </h3>
              
              {booking.tour.destination && (
                <div className="flex items-center text-sm text-slate-500 mb-3">
                  <MapPin size={14} className="me-1 flex-shrink-0" />
                  <span className="truncate">{booking.tour.destination.name}</span>
                </div>
              )}

              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3 text-sm">
                <div className="flex items-center text-slate-600">
                  <Calendar size={16} className="me-2 text-slate-400 flex-shrink-0" />
                  <span className="truncate">
                    {bookingDay(booking.bookingDate, locale, SHORT_DAY)}
                  </span>
                </div>
                <div className="flex items-center text-slate-600">
                  <Clock size={16} className="me-2 text-slate-400 flex-shrink-0" />
                  <span className="truncate">{booking.bookingTime}</span>
                </div>
                <div className="flex items-center text-slate-600">
                  <Users size={16} className="me-2 text-slate-400 flex-shrink-0" />
                  <span className="truncate">{partyLine(t, booking, booking.participants, locale)}</span>
                </div>
              </div>
            </div>

            {/* Price and Action */}
            <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-start gap-3 sm:gap-2 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-200">
              <div className="text-end">
                <div className="text-xs text-slate-500 mb-1">{t('totalPrice')}</div>
                <div className="text-2xl font-bold text-slate-900">
                  ${safeToFixed(booking.totalPrice)}
                </div>
              </div>
              <button
                onClick={() => router.push(`/user/bookings/${booking._id}`)}
                className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-full hover:bg-blue-700 transition-colors text-sm font-medium whitespace-nowrap"
              >
                {t('viewDetails')}
                <ChevronRight size={16} className="rtl:rotate-180" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default function BookingsPage() {
  const { token, isAuthenticated, user } = useAuth();
  const router = useRouter();
  const t = useTranslations('account');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const locale = useLocale();
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [addressOpen, setAddressOpen] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const askFor = (next: number) => `/api/bookings?locale=${locale}&limit=${PAGE_SIZE}&page=${next}`;

  useEffect(() => {
    if (!isAuthenticated) {
      router.push('/login?redirect=/user/bookings');
      return;
    }

    const fetchBookings = async () => {
      if (!token) return;

      setLoading(true);
      setError(null);

      try {
        const response = await fetch(askFor(1), {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          if (response.status === 401) {
            toast.error(t('sessionExpired'));
            router.push('/login?redirect=/user/bookings');
            return;
          }
          throw new Error(String(response.status));
        }

        const data = await response.json();
        setBookings(data.data || []);
        setTotal(data.pagination?.totalCount ?? (data.data || []).length);
        setPage(1);
        setAddressOpen(data.addressConfirmed === false);
      } catch (err) {
        console.error('Error fetching bookings:', err);
        setError(t('loadBookingsFailed'));
      } finally {
        setLoading(false);
      }
    };

    fetchBookings();
  }, [isAuthenticated, token, router, t, locale]);

  const showMore = async () => {
    setLoadingMore(true);
    try {
      const response = await fetch(askFor(page + 1), { headers: { 'Authorization': `Bearer ${token}` } });
      if (!response.ok) throw new Error(String(response.status));
      const data = await response.json();
      setBookings((shown) => [...shown, ...((data.data || []) as Booking[]).filter((next) => !shown.some((booking) => booking._id === next._id))]);
      setPage(page + 1);
    } catch (err) {
      console.error('Error fetching more bookings:', err);
      toast.error(t('loadBookingsFailed'));
    } finally {
      setLoadingMore(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100 py-12 px-4">
        <div className="max-w-5xl mx-auto">
          <div className="h-10 w-48 bg-gray-200 rounded animate-pulse mb-8"></div>
          <div className="space-y-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="bg-white rounded-2xl p-6 shadow-sm animate-pulse">
                <div className="flex gap-4">
                  <div className="w-64 h-40 bg-gray-200 rounded"></div>
                  <div className="flex-1 space-y-4">
                    <div className="h-6 bg-gray-200 rounded w-3/4"></div>
                    <div className="h-4 bg-gray-200 rounded w-1/2"></div>
                    <div className="h-4 bg-gray-200 rounded w-2/3"></div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100 py-12 px-4">
        <div className="max-w-5xl mx-auto">
          <div className="bg-red-50 border border-red-200 rounded-2xl p-6">
            <div className="flex items-center gap-3 text-red-600 mb-4">
              <AlertTriangle size={24} />
              <h3 className="font-semibold text-lg">{t('loadBookingsFailed')}</h3>
            </div>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-red-600 text-white rounded-full hover:bg-red-700 transition-colors"
            >
              {t('tryAgain')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100 py-12 px-4">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-4xl font-bold text-slate-900 mb-2">{t('nav.bookings')}</h1>
          <p className="text-slate-600">
            {t('bookingsCount', { count: total, n: total })}
          </p>
        </div>

        {addressOpen && user?.email && <ConfirmAddressNotice email={user.email} />}

        {/* Bookings List */}
        {bookings.length === 0 ? (
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-12 text-center">
            <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <Calendar className="w-10 h-10 text-slate-400" />
            </div>
            <h3 className="text-xl font-semibold text-slate-900 mb-2">{t('noBookingsTitle')}</h3>
            <p className="text-slate-600 mb-6">
              {t('noBookingsText')}
            </p>
            <button
              onClick={() => router.push('/tours')}
              className="px-6 py-3 bg-blue-600 text-white rounded-full hover:bg-blue-700 transition-colors font-medium"
            >
              {t('browseTours')}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {bookings.map((booking) => (
              <BookingCard key={booking._id} booking={booking} />
            ))}
            {page * PAGE_SIZE < total && (
              <div className="pt-4 text-center">
                <button type="button" onClick={showMore} disabled={loadingMore} className="min-h-[48px] rounded-full bg-blue-600 px-8 py-3 font-medium text-white hover:bg-blue-700 disabled:opacity-60">
                  {t(loadingMore ? 'loading' : 'showMoreBookings')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
