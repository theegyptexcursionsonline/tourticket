'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Tour, Booking as BookingType } from '@/types';
import {
  Calendar,
  Clock,
  Users,
  Ticket,
  Compass,
  ChevronRight,
} from 'lucide-react';
import { Link } from '@/i18n/routing';
import Image from 'next/image';
import { motion, AnimatePresence } from 'framer-motion';
import { parseLocalDate } from '@/utils/date';
import { useLocale, useTranslations } from 'next-intl';
import { bookingDay } from '@/lib/i18n/accountFormat';

interface PopulatedBooking extends Omit<BookingType, 'tour'> {
  tour: Tour;
}

/* ---------- StatCard (mobile-optimized) ---------- */
const StatCard = ({ title, value, icon: Icon }: { title: string; value: string | number; icon: React.ElementType }) => (
  <motion.div
    initial={{ opacity: 0, y: 6 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.28 }}
    className="bg-white rounded-xl sm:rounded-2xl shadow-sm border border-slate-100 flex flex-col sm:flex-row items-center sm:items-center gap-1.5 sm:gap-3 px-2 sm:px-4 py-2 sm:py-3 flex-1 min-w-0"
  >
    <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center bg-rose-50 border border-rose-100 text-rose-600 flex-shrink-0">
      <Icon size={14} className="sm:w-4 sm:h-4" />
    </div>

    <div className="flex-1 min-w-0 text-center sm:text-start">
      <p className="text-lg sm:text-xl lg:text-2xl font-extrabold text-slate-900 leading-tight">{value}</p>
      <p className="text-[9px] sm:text-[11px] text-slate-500 uppercase tracking-wider leading-tight truncate">{title}</p>
    </div>
  </motion.div>
);

/* ---------- Booking Card (mobile-first) ---------- */
const BookingCard = ({ booking }: { booking: PopulatedBooking & { dateString?: string; time?: string; guests?: number } }) => {
  const t = useTranslations('account');
  const locale = useLocale();
  const guests = booking.guests || booking.adults || 0;
  // Prefer dateString (YYYY-MM-DD) for timezone-safe display, fall back to date
  const dateSource = booking.dateString || booking.date || booking.bookingDate;
  const bookingDate = parseLocalDate(dateSource) || new Date(booking.bookingDate);
  // A trip today is still ahead, as in the counts above.
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const isPast = bookingDate < today;

  return (
    <motion.article
      layout
      initial={{ opacity: 0, scale: 0.995 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.995 }}
      transition={{ duration: 0.25 }}
      className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden hover:shadow-md transition-all duration-300"
      aria-label={t('bookingFor', { title: booking.tour.title })}
    >
      <div className="flex flex-col md:flex-row">
        <div className="relative w-full h-48 md:w-64 md:h-auto flex-shrink-0">
          <Image 
            src={booking.tour.image} 
            alt={booking.tour.title} 
            fill 
            className="object-cover" 
            sizes="(max-width: 768px) 100vw, 256px"
          />
          
          <div className="absolute start-3 top-3 px-3 py-1 rounded-lg bg-black/70 text-white text-xs font-semibold backdrop-blur-sm">
            {typeof booking.tour.destination === 'object' ? booking.tour.destination?.name ?? t('tour') : t('tour')}
          </div>
          
          {isPast && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50 backdrop-blur-sm">
              <span className="text-white font-bold text-sm tracking-wider px-3 py-1 rounded-lg bg-black/40">
                {t('completed')}
              </span>
            </div>
          )}
        </div>

        <div className="p-5 flex flex-col flex-grow min-w-0">
          <h3 className="text-xl font-semibold text-slate-900 leading-tight mb-3 line-clamp-2">
            {booking.tour.title}
          </h3>

          <div className="space-y-2 mb-4 flex-grow">
            <div className="flex items-center gap-2 text-slate-600 text-sm">
              <Calendar size={14} className="flex-shrink-0" />
              <span className="font-medium">{bookingDay(booking.dateString || booking.date || booking.bookingDate, locale)}</span>
            </div>
            
            <div className="flex items-center gap-2 text-slate-600 text-sm">
              <Clock size={14} className="flex-shrink-0" />
              <span>{booking.time || booking.bookingTime}</span>
            </div>

            <div className="flex items-center gap-2 text-slate-600 text-sm">
              <Users size={14} className="flex-shrink-0" />
              <span>{t('guests.guests', { count: guests, n: guests })}</span>
            </div>
          </div>

          <div className="flex justify-end pt-3 border-t border-slate-100 md:border-0 md:pt-0">
            <Link 
              href={`/user/bookings/${booking._id}`} 
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 active:bg-red-800 transition-colors touch-manipulation"
            >
              {t('viewDetails')}
              <ChevronRight size={14} className="rtl:rotate-180" />
            </Link>
          </div>
        </div>
      </div>
    </motion.article>
  );
};

/* ---------- Skeleton (responsive) ---------- */
const SkeletonCard = () => (
  <div className="animate-pulse bg-white rounded-2xl border border-slate-100 overflow-hidden">
    <div className="flex flex-col md:flex-row">
      <div className="w-full h-48 md:w-64 bg-slate-200 flex-shrink-0" />
      <div className="p-5 flex-1 space-y-3">
        <div className="h-5 bg-slate-200 rounded w-3/4" />
        <div className="space-y-2">
          <div className="h-4 bg-slate-200 rounded w-1/2" />
          <div className="h-4 bg-slate-200 rounded w-2/3" />
          <div className="h-4 bg-slate-200 rounded w-1/3" />
        </div>
        <div className="flex justify-end pt-2">
          <div className="h-9 w-28 bg-slate-200 rounded-lg" />
        </div>
      </div>
    </div>
  </div>
);

/* ---------- Page ---------- */
export default function UserDashboardPage() {
  return <DashboardContent />;
}

const DashboardContent = () => {
  const { user, token } = useAuth();
  const t = useTranslations('account');
  const locale = useLocale();
  const [bookings, setBookings] = useState<PopulatedBooking[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const userName = user?.name || (user?.firstName && user?.lastName ? `${user.firstName} ${user.lastName}` : user?.firstName || t('traveler'));

  useEffect(() => {
    if (!token) {
      queueMicrotask(() => setIsLoading(false));
      return;
    }

    const fetchBookings = async () => {
      try {
        const response = await fetch(`/api/user/bookings?locale=${locale}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!response.ok) {
          throw new Error(String(response.status));
        }

        const data = await response.json();
        
        if (data.success) {
          // A booking outlives its tour; the bookings page still lists it, this
          // summary shows only trips it can picture.
          setBookings(data.data || []);
          setError(null);
        } else {
          throw new Error('0');
        }
      } catch (err) {
        console.error('Booking fetch error:', err);
        setError(t('loadBookingsFailed'));
        setBookings([]);
      } finally {
        setIsLoading(false);
      }
    };

    fetchBookings();
  }, [token, t, locale]);

  const { upcomingBookings, pastBookings } = useMemo(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return bookings.reduce(
      (acc, booking) => {
        const bdate = parseLocalDate((booking as { dateString?: string }).dateString || booking.date || booking.bookingDate) || new Date(booking.bookingDate);
        if (bdate >= now) {
          acc.upcomingBookings.push(booking);
        } else {
          acc.pastBookings.push(booking);
        }
        return acc;
      },
      { upcomingBookings: [] as PopulatedBooking[], pastBookings: [] as PopulatedBooking[] }
    );
  }, [bookings]);

  const totalBookings = bookings.length;
  const upcomingCount = upcomingBookings.length;
  const pastCount = pastBookings.length;

  return (
    <div className="w-full">
      {/* Hero section with stats */}
      <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm border border-slate-100 mb-6 sm:mb-8">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between lg:gap-8">
          {/* User Info */}
          <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1 mb-5 lg:mb-0">
            <div className="relative w-14 h-14 sm:w-16 sm:h-16 md:w-20 md:h-20 rounded-full overflow-hidden bg-slate-100 flex-shrink-0 ring-2 ring-slate-100">
              {user?.picture || user?.photoURL ? (
                <Image
                  src={user.picture || user.photoURL || ''}
                  alt={userName}
                  fill
                  className="object-cover"
                  sizes="80px"
                />
              ) : (
                <div className="flex items-center justify-center w-full h-full text-white text-lg sm:text-xl font-bold bg-rose-500">
                  {userName?.[0]?.toUpperCase() ?? ''}
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold text-slate-900 leading-tight">
                {t('welcomeBack', { name: userName.split(' ')[0] || t('traveler') })}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5 sm:mt-1 leading-relaxed">
                {t('summary')}
              </p>
            </div>
          </div>

          {/* Stats Cards - Grid on mobile, flex on larger screens */}
          <div className="grid grid-cols-3 gap-2 sm:gap-3 lg:gap-4 lg:flex lg:flex-shrink-0">
            <StatCard title={t('totalTrips')} value={totalBookings} icon={Ticket} />
            <StatCard title={t('upcoming')} value={upcomingCount} icon={Calendar} />
            <StatCard title={t('completed')} value={pastCount} icon={Compass} />
          </div>
        </div>
      </div>

      {/* Content */}
      <div>
        <AnimatePresence>
          {isLoading ? (
            <div className="space-y-6">
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : error ? (
            <div className="text-center py-12 bg-red-50 text-red-700 p-6 rounded-2xl">
              <p className="font-medium">{error}</p>
              <button 
                onClick={() => window.location.reload()} 
                className="mt-4 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700"
              >
                {t('tryAgain')}
              </button>
            </div>
          ) : (
            <div className="space-y-12">
              <section>
                <h2 className="text-2xl font-bold text-slate-900 mb-6">
                  {t('upcomingBookings')}
                </h2>
                
                {upcomingBookings.length > 0 ? (
                  <div className="space-y-6">
                    <AnimatePresence>
                      {upcomingBookings.filter((booking) => booking.tour).map((booking) => (
                        <BookingCard key={booking._id} booking={booking} />
                      ))}
                    </AnimatePresence>
                  </div>
                ) : (
                  <div className="text-center py-12 bg-white rounded-2xl shadow-sm border border-slate-100">
                    <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-slate-100 flex items-center justify-center">
                      <Compass size={24} className="text-slate-400" />
                    </div>
                    <h3 className="text-lg font-semibold text-slate-800 mb-2">
                      {t('noUpcomingTitle')}
                    </h3>
                    <p className="text-sm text-slate-500 mb-6 max-w-sm mx-auto leading-relaxed">
                      {t('noUpcomingText')}
                    </p>
                    <Link 
                      href="/tours" 
                      className="inline-flex items-center gap-2 bg-red-600 text-white px-6 py-3 rounded-lg hover:bg-red-700 active:bg-red-800 transition-colors font-medium touch-manipulation"
                    >
                      {t('browseTours')}
                      <ChevronRight size={16} className="rtl:rotate-180" />
                    </Link>
                  </div>
                )}
              </section>
            </div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
