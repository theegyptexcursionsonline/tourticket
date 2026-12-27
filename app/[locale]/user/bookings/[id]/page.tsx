'use client';

import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';
import { useAuth } from '@/contexts/AuthContext';
import {
  ArrowLeft,
  Calendar,
  Clock,
  Phone,
  Users,
  MapPin,
  MessageSquare,
  AlertTriangle,
  RefreshCw,
  XCircle,
  CheckCircle,
  Package,
  Receipt,
  QrCode,
  CreditCard,
  Ticket,
  Info
} from 'lucide-react';
import Image from 'next/image';
import toast from 'react-hot-toast';
import QRCode from 'qrcode';
import { cancellationPolicySummary } from '@/lib/bookings/cancellationPolicy';
import { contentPath } from '@/lib/content/contentUrl';
import { storedAddOnUnits } from '@/lib/checkout/addOnPricing';
import { bookingBreakdown, breakdownRowLabel } from '@/lib/checkout/bookingBreakdown';
import type { PriceBreakdownRow } from '@/lib/checkout/cartTotals';
import { bookingDay, partyLine } from '@/lib/i18n/accountFormat';

interface BookingUser {
  _id: string;
  firstName?: string;
  lastName?: string;
  name?: string;
  email: string;
}

interface BookingTour {
  _id: string;
  title: string;
  image?: string;
  images?: string[];
  duration?: string;
  destination?: {
    _id: string;
    name: string;
    slug?: string;
  };
  rating?: number;
  slug?: string;
  meetingPoint?: string;
}

interface BookingDetails {
  _id: string;
  bookingReference?: string;
  tour: BookingTour;
  user: BookingUser;
  date: string;
  dateString?: string;
  time: string;
  guests: number;
  totalPrice: number;
  status: 'Confirmed' | 'Pending' | 'Completed' | 'Cancelled' | 'Refunded' | 'Partial_Refund';
  adultGuests?: number;
  childGuests?: number;
  infantGuests?: number;
  paymentId?: string;
  paymentMethod?: string;
  /** Present only on bookings we cancelled since the full-refund rule. */
  cancelledBy?: 'company' | 'customer';
  refundState?: string;
  refundAmount?: number;
  refundRequestedAmount?: number;
  refundReason?: string;
  specialRequests?: string;
  emergencyContact?: string;
  selectedAddOns?: { [key: string]: number };
  selectedBookingOption?: {
    _id: string;
    title: string;
    price: number;
    type?: string;
    originalPrice?: number;
    duration?: string;
    badge?: string;
  };
  addOnQuantityVersion?: number;
  /** Written at checkout; carries the unit contract for per-couple/family/group options. */
  priceSnapshot?: {
    guestPrices?: { adult?: number; child?: number; infant?: number };
    unitPricing?: { unitSize: number; unitPrice: number } | null;
  };
  selectedAddOnDetails?: {
    [key: string]: {
      title: string;
      price: number;
      perGuest?: boolean;
    };
  };
  createdAt: string;
  updatedAt: string;
}

// Safe toFixed helper - handles undefined/null/NaN values
const safeToFixed = (value: number | undefined | null, digits = 2): string => {
  if (value === undefined || value === null || isNaN(Number(value))) return (0).toFixed(digits);
  return Number(value).toFixed(digits);
};

const DetailItem = ({ icon: Icon, label, value, className = "" }: {
  icon: React.ElementType;
  label: string;
  value: string | number | React.ReactNode;
  className?: string;
}) => (
  <div className={`flex items-start text-slate-700 ${className}`}>
    <Icon className="h-5 w-5 me-3 text-slate-400 mt-0.5 flex-shrink-0" />
    <div className="min-w-0 flex-1">
      <span className="font-semibold text-slate-600">{label}:</span>
      <div className="mt-1">{value}</div>
    </div>
  </div>
);

const UserBookingDetailPage = () => {
  const [booking, setBooking] = useState<BookingDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');
  
  const params = useParams();
  const router = useRouter();
  const { token } = useAuth();
  const t = useTranslations('account');
  const locale = useLocale();
  const id = params.id as string;

  // Generate QR Code
  useEffect(() => {
    if (booking?.bookingReference || booking?._id) {
      const bookingId = booking.bookingReference || booking._id;
      const verificationUrl = `${window.location.origin}/booking/verify/${bookingId}`;
      
      QRCode.toDataURL(verificationUrl, {
        width: 300,
        margin: 2,
        color: {
          dark: '#000000',
          light: '#FFFFFF',
        },
      })
        .then(setQrCodeUrl)
        .catch((err) => console.error('Error generating QR code:', err));
    }
  }, [booking]);

  const fetchBooking = useCallback(async () => {
    if (!token) {
      router.push('/login?redirect=/user/bookings');
      return;
    }

    setLoading(true);
    setError(null);
    
    try {
      const response = await fetch(`/api/bookings/${id}?locale=${locale}`, {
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
        if (response.status === 404) {
          setBooking(null);
          return;
        }
        throw new Error(`Failed to fetch booking details (${response.status})`);
      }

      const data = await response.json();
      const found = data.data || data;
      // A booking outlives its tour: everything but the tour itself still shows.
      setBooking({ ...found, tour: found.tour ?? { _id: '', title: t('tourGoneTitle') } });
    } catch (err) {
      setError(t('detail.errorText'));
      console.error('Error fetching booking:', err);
    } finally {
      setLoading(false);
    }
  }, [id, router, token, t, locale]);

  useEffect(() => {
    if (!id) return;
    const timer = window.setTimeout(() => void fetchBooking(), 0);
    return () => window.clearTimeout(timer);
  }, [fetchBooking, id]);

  const handleCancelBooking = async () => {
    if (!booking || !token) return;
    
    setCancelling(true);
    try {
      const response = await fetch(`/api/bookings/${id}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ reason: cancelReason }),
      });

      if (!response.ok) {
        // The English site keeps the server's own reason (closed window, already
        // cancelled); it has no translation, so other languages get ours.
        const errorData = await response.json().catch(() => ({}));
        throw new Error((locale === 'en' && errorData.error) || t('detail.cancelFailed'));
      }

      const result = await response.json();
      
      if (response.status === 202 || result.refundStatus === 'pending') {
        toast(t('detail.refundPending'), { icon: '⏳' });
      } else if (result.refundStatus === 'manual_required') {
        toast.success(t('detail.refundManual'));
      } else {
        toast.success(
          result.refundAmount > 0
            ? t('detail.refundConfirmed', { amount: `$${safeToFixed(result.refundAmount)}` })
            : t('detail.cancelled'),
        );
      }
      
      setShowCancelModal(false);
      fetchBooking();
    } catch (err) {
      console.error('Error cancelling booking:', err);
      toast.error(err instanceof TypeError ? t('detail.cancelFailed') : (err as Error).message);
    } finally {
      setCancelling(false);
    }
  };

  const getStatusBadge = (status: string) => {
    const baseClasses = "px-4 py-2 text-sm font-semibold rounded-full inline-flex items-center gap-2";
    switch (status) {
      case 'Confirmed':
        return `${baseClasses} bg-green-100 text-green-800`;
      case 'Pending':
        return `${baseClasses} bg-yellow-100 text-yellow-800`;
      case 'Completed':
        return `${baseClasses} bg-indigo-100 text-indigo-800`;
      case 'Cancelled':
        return `${baseClasses} bg-red-100 text-red-800`;
      case 'Refunded':
      case 'Partial_Refund':
        return `${baseClasses} bg-blue-100 text-blue-800`;
      default:
        return `${baseClasses} bg-gray-100 text-gray-800`;
    }
  };

  // The same lines as breakdownRowLabel, in the visitor's language.
  const rowLabel = (row: PriceBreakdownRow) => {
    if (locale === 'en') return breakdownRowLabel(row);
    const price = `$${row.unitPrice.toFixed(2)}`;
    const count = (kind: 'units' | 'adults' | 'children' | 'infants') => t(`guests.${kind}`, { count: row.count, n: row.count });
    if (row.kind === 'units') return `${count('units')} × ${price}`;
    if (row.kind === 'adults' || row.kind === 'children') return `${count(row.kind)} × ${price}`;
    return row.kind === 'infants' ? count('infants') : t('detail.addOns');
  };

  const canCancelBooking = () => {
    if (!booking) return false;
    if (['Completed', 'Cancelled', 'Refunded', 'Partial_Refund'].includes(booking.status)) return false;

    // Use dateString for timezone-safe date parsing
    const dateSource = booking.dateString || booking.date;
    const dateStr = typeof dateSource === 'string' ? dateSource : new Date(dateSource).toISOString();
    const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);

    let bookingDate: Date;
    if (match) {
      const [, year, month, day] = match;
      bookingDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
    } else {
      bookingDate = new Date(booking.date);
    }

    const now = new Date();
    const hoursUntilBooking = (bookingDate.getTime() - now.getTime()) / (1000 * 60 * 60);

    return hoursUntilBooking > 24;
  };

  const companyCancellationText = () => {
    if (booking?.refundState === 'manual_required') return t('detail.companyManual', { amount: `$${safeToFixed(booking.refundRequestedAmount)}` });
    if (!booking?.refundState) return t('detail.companyReturning');
    return Number(booking.refundAmount) > 0
      ? t('detail.companyRefunded', { amount: `$${safeToFixed(booking.refundAmount)}` })
      : t('detail.companyNothing');
  };

  // Pricing breakdown, rebuilt from the same authority that priced checkout.
  // Never re-derive per-guest lines here: a per-couple/family/group option is
  // charged in whole units and multiplying its price by the adult count
  // overstates every line it touches.
  const calculatePricing = () => {
    if (!booking) return null;
    const { rows, subtotal, addOnsTotal, serviceFee, tax } = bookingBreakdown(booking);
    const calculatedTotal = subtotal + serviceFee + tax;
    // The charged figure on the record is the money that moved; prefer it.
    const total = booking.totalPrice > subtotal ? booking.totalPrice : calculatedTotal;
    return { rows, subtotal, addOnsTotal, serviceFee, tax, total };
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100 py-12 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="h-8 w-1/4 bg-gray-200 rounded animate-pulse mb-6"></div>
          <div className="bg-white p-8 rounded-2xl shadow-sm animate-pulse">
            <div className="h-6 w-1/2 bg-gray-300 rounded mb-4"></div>
            <div className="h-4 w-1/3 bg-gray-200 rounded mb-8"></div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div>
                <div className="h-64 w-full bg-gray-200 rounded-lg mb-4"></div>
                <div className="h-5 w-3/4 bg-gray-300 rounded"></div>
              </div>
              <div>
                <div className="space-y-4">
                  {[...Array(6)].map((_, i) => (
                    <div key={i} className="h-4 bg-gray-200 rounded"></div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100 py-12 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="bg-red-50 border border-red-200 rounded-2xl p-6">
            <div className="flex items-center mb-4">
              <AlertTriangle className="h-6 w-6 text-red-600 me-3" />
              <h3 className="text-red-800 font-semibold text-lg">{t('detail.errorTitle')}</h3>
            </div>
            <p className="text-red-600 mb-4">{error}</p>
            <div className="flex gap-3">
              <button 
                onClick={fetchBooking}
                className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-full hover:bg-red-700 transition-colors"
              >
                <RefreshCw size={16} />
                {t('tryAgain')}
              </button>
              <button 
                onClick={() => router.back()}
                className="px-4 py-2 border border-red-300 text-red-700 rounded-full hover:bg-red-50 transition-colors"
              >
                {t('detail.back')}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100 py-12 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="text-center py-12">
            <h3 className="text-lg font-semibold text-slate-700 mb-2">{t('detail.notFoundTitle')}</h3>
            <p className="text-slate-500 mb-4">{t('detail.notFoundText')}</p>
            <button 
              onClick={() => router.back()}
              className="px-4 py-2 bg-blue-600 text-white rounded-full hover:bg-blue-700 transition-colors"
            >
              {t('detail.back')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pricing = calculatePricing();

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100 py-12 px-4">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="flex items-center">
            <button 
              onClick={() => router.back()} 
              className="p-2 rounded-full hover:bg-white/50 me-4 transition-colors"
              aria-label={t('detail.back')}
            >
              <ArrowLeft className="h-5 w-5 text-slate-600 rtl:rotate-180" />
            </button>
            <div>
              <h1 className="text-3xl font-bold text-slate-900">{t('detail.title')}</h1>
              <p className="text-slate-600 text-sm">
                {booking.bookingReference ? (
                  <>{t('detail.reference')}: <span dir="ltr" className="font-mono font-semibold">{booking.bookingReference}</span></>
                ) : (
                  t('bookingId', { id: booking._id })
                )}
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            <button 
              onClick={fetchBooking}
              className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-full hover:bg-slate-50 transition-colors"
            >
              <RefreshCw size={16} />
              {t('detail.refresh')}
            </button>
          </div>
        </div>

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column - Tour & QR */}
          <div className="lg:col-span-1 space-y-6">
            {/* Tour Card */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="aspect-video rounded-t-2xl overflow-hidden bg-slate-100">
                <Image
                  src={booking.tour.image || booking.tour.images?.[0] || '/bg.png'}
                  alt={booking.tour.title}
                  width={500}
                  height={300}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-4">
                <h2 className="text-lg font-bold text-slate-900 mb-2">{booking.tour.title}</h2>
                {booking.tour.destination && (
                  <div className="flex items-center text-sm text-slate-600 mb-4">
                    <MapPin size={14} className="me-1" />
                    {booking.tour.destination.name}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-slate-50 rounded-lg p-3">
                    <div className="text-xl font-bold text-slate-900">${safeToFixed(booking.totalPrice)}</div>
                    <div className="text-xs text-slate-500">{t('detail.totalPaid')}</div>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-3">
                    <div className="text-xl font-bold text-slate-900">{booking.guests}</div>
                    <div className="text-xs text-slate-500">{t('detail.guestsLabel')}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* QR Code Card */}
            {qrCodeUrl && booking.status === 'Confirmed' && (
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
                <div className="flex items-center gap-2 mb-4">
                  <QrCode className="w-5 h-5 text-blue-600" />
                  <h3 className="font-bold text-slate-900">{t('detail.ticket')}</h3>
                </div>
                <div className="bg-slate-50 rounded-xl p-4 mb-4">
                  <Image 
                    src={qrCodeUrl} 
                    alt={t('detail.qrAlt')} 
                    width={300} 
                    height={300}
                    className="w-full h-auto"
                  />
                </div>
                <p className="text-xs text-slate-600 text-center">
                  {t('detail.qrHint')}
                </p>
              </div>
            )}

            {/* Status Badge */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
              <span className={`${getStatusBadge(booking.status)} w-full justify-center`}>
                {booking.status === 'Confirmed' && <CheckCircle size={16} />}
                {booking.status === 'Completed' && <CheckCircle size={16} />}
                {booking.status === 'Cancelled' && <XCircle size={16} />}
                {t(`status.${booking.status}`)}
              </span>
              
              {booking.status === 'Cancelled' && booking.cancelledBy === 'company' && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
                  <p className="font-semibold text-slate-900">{t('detail.companyTitle')}</p>
                  <p className="mt-1">{companyCancellationText()}</p>
                  {booking.refundState && booking.refundReason && (
                    <p className="mt-2 break-words" dir="auto">{t('detail.companyReason', { reason: booking.refundReason })}</p>
                  )}
                </div>
              )}

              {canCancelBooking() && (
                <button
                  onClick={() => setShowCancelModal(true)}
                  className="w-full mt-3 flex items-center justify-center gap-2 px-4 py-2.5 text-sm border-2 border-red-300 text-red-600 rounded-full hover:bg-red-50 transition-colors font-semibold"
                >
                  <XCircle size={16} />
                  {t('detail.cancel')}
                </button>
              )}
            </div>
          </div>

          {/* Right Column - Details */}
          <div className="lg:col-span-2 space-y-6">
            {/* Booking Information */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
              <h3 className="text-lg font-bold text-slate-900 mb-4 pb-2 border-b border-slate-200 flex items-center">
                <Ticket className="w-5 h-5 me-2 text-blue-600" />
                {t('detail.information')}
              </h3>
              <div className="space-y-4">
                <DetailItem
                  icon={Calendar}
                  label={t('detail.tourDate')}
                  value={bookingDay(booking.dateString || booking.date, locale)}
                />
                <DetailItem 
                  icon={Clock} 
                  label={t('detail.time')} 
                  value={booking.time}
                />
                <DetailItem
                  icon={Users}
                  label={t('detail.participants')}
                  value={partyLine(t, booking, booking.guests, locale)}
                />
                {booking.selectedBookingOption && (
                  <DetailItem
                    icon={Package}
                    label={t('detail.option')}
                    value={
                      <div>
                        <span className="text-blue-600 font-medium block">
                          {booking.selectedBookingOption.title}
                        </span>
                        {booking.selectedBookingOption.duration && (
                          <span className="text-sm text-slate-500">
                            {t('detail.duration')}: {booking.selectedBookingOption.duration}
                          </span>
                        )}
                      </div>
                    }
                  />
                )}
                {booking.tour.duration && !booking.selectedBookingOption?.duration && (
                  <DetailItem
                    icon={Clock}
                    label={t('detail.duration')}
                    value={booking.tour.duration}
                  />
                )}
                {booking.tour.meetingPoint && (
                  <DetailItem
                    icon={MapPin}
                    label={t('detail.meetingPoint')}
                    value={booking.tour.meetingPoint}
                  />
                )}
                <DetailItem
                  icon={Calendar}
                  label={t('detail.bookedOn')}
                  value={bookingDay(booking.createdAt, locale)}
                />
              </div>
            </div>

            {/* Pricing Breakdown */}
            {pricing && (
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
                <h3 className="text-lg font-bold text-slate-900 mb-4 pb-2 border-b border-slate-200 flex items-center">
                  <Receipt className="w-5 h-5 me-2 text-green-600" />
                  {t('detail.pricing')}
                </h3>
                <div className="space-y-3">
                  {pricing.rows.filter((row) => row.kind !== 'addOns').map((row) => (
                    <div key={row.kind} className="flex justify-between text-slate-700">
                      <span>{rowLabel(row)}</span>
                      {row.amount === 0 ? (
                        <span className="font-semibold text-green-600">{t('detail.free')}</span>
                      ) : (
                        <span className="font-semibold">${safeToFixed(row.amount)}</span>
                      )}
                    </div>
                  ))}

                  {pricing.addOnsTotal > 0 && (
                    <>
                      <div className="border-t pt-3 mt-3"></div>
                      <div className="flex justify-between text-slate-700">
                        <span>{t('detail.addOns')}</span>
                        <span className="font-semibold">${safeToFixed(pricing.addOnsTotal)}</span>
                      </div>
                    </>
                  )}
                  
                  <div className="border-t pt-3 mt-3"></div>
                  <div className="flex justify-between text-slate-700">
                    <span>{t('detail.subtotal')}</span>
                    <span className="font-semibold">${safeToFixed(pricing.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 text-sm">
                    <span>{t('detail.serviceFee')}</span>
                    <span>${safeToFixed(pricing.serviceFee)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 text-sm">
                    <span>{t('detail.tax')}</span>
                    <span>${safeToFixed(pricing.tax)}</span>
                  </div>
                  
                  <div className="border-t-2 border-slate-300 pt-3 mt-3 flex justify-between">
                    <span className="text-lg font-bold text-slate-900">{t('detail.totalPaid')}</span>
                    <span className="text-lg font-bold text-green-600">${safeToFixed(pricing.total)}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Payment Information */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
              <h3 className="text-lg font-bold text-slate-900 mb-4 pb-2 border-b border-slate-200 flex items-center">
                <CreditCard className="w-5 h-5 me-2 text-green-600" />
                {t('detail.payment')}
              </h3>
              <div className="space-y-4">
                {booking.paymentMethod && (
                  <DetailItem 
                    icon={CreditCard} 
                    label={t('detail.paymentMethod')} 
                    value={
                      <span className="capitalize bg-slate-100 px-3 py-1 rounded-full text-sm font-medium">
                        {booking.paymentMethod}
                      </span>
                    }
                  />
                )}
                {booking.paymentId && (
                  <DetailItem 
                    icon={Receipt} 
                    label={t('detail.paymentId')} 
                    value={
                      <code className="bg-slate-100 px-2 py-1 rounded text-sm font-mono">
                        {booking.paymentId}
                      </code>
                    }
                  />
                )}
              </div>
            </div>

            {/* Selected Add-ons */}
            {booking.selectedAddOns && Object.keys(booking.selectedAddOns).length > 0 && (
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
                <h3 className="text-lg font-bold text-slate-900 mb-4 pb-2 border-b border-slate-200 flex items-center">
                  <Package className="w-5 h-5 me-2 text-blue-600" />
                  {t('detail.selectedAddOns')}
                </h3>
                <div className="space-y-3">
                  {Object.entries(booking.selectedAddOns).map(([addOnId, quantity]) => {
                    const addOnDetail = booking.selectedAddOnDetails?.[addOnId];
                    if (!addOnDetail || quantity === 0) return null;
                    
                    const addOnQuantity = storedAddOnUnits(addOnDetail, quantity, booking.adultGuests || 0, booking.childGuests || 0);
                    const addOnTotal = addOnDetail.price * addOnQuantity;
                    
                    return (
                      <div
                        key={addOnId}
                        className="flex items-center justify-between bg-slate-50 rounded-lg p-4 border border-slate-200"
                      >
                        <div className="flex items-center">
                          <div className="w-2 h-2 bg-blue-500 rounded-full me-3"></div>
                          <div>
                            <div className="font-medium text-slate-800">
                              {addOnDetail.title}
                            </div>
                            <div className="text-sm text-slate-500">
                              {addOnDetail.perGuest ? t('detail.perPersonUnits', { units: t('guests.units', { count: addOnQuantity, n: addOnQuantity }) }) : t('detail.perBooking')}
                            </div>
                          </div>
                        </div>
                        <div className="text-end">
                          <div className="font-semibold text-slate-700">
                            ${safeToFixed(addOnTotal)}
                          </div>
                          <div className="text-xs text-slate-500">
                            ${safeToFixed(addOnDetail.price)} {addOnDetail.perGuest ? t('detail.perPerson') : t('detail.inTotal')}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Special Requests */}
            {booking.specialRequests && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6">
                <h3 className="font-bold text-amber-900 mb-3 flex items-center">
                  <MessageSquare className="w-5 h-5 me-2" />
                  {t('detail.specialRequests')}
                </h3>
                <p className="text-amber-800">{booking.specialRequests}</p>
              </div>
            )}

            {/* Emergency Contact */}
            {booking.emergencyContact && (
              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-6">
                <h3 className="font-bold text-rose-900 mb-3 flex items-center">
                  <Phone className="w-5 h-5 me-2" />
                  {t('detail.emergencyContact')}
                </h3>
                <p className="text-rose-800">{booking.emergencyContact}</p>
              </div>
            )}

            {/* Important Information */}
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-6">
              <h3 className="font-bold text-blue-900 mb-3 flex items-center">
                <Info className="w-5 h-5 me-2" />
                {t('detail.important')}
              </h3>
              <ul className="space-y-2 text-sm text-blue-800">
                <li className="flex items-start">
                  <span className="me-2">•</span>
                  <span>{t('detail.arriveEarly')}</span>
                </li>
                <li className="flex items-start">
                  <span className="me-2">•</span>
                  <span>{t('detail.bringCopy')}</span>
                </li>
                <li className="flex items-start">
                  <span className="me-2">•</span>
                  <span>{t('detail.questions', { phone: '\u2066+20 11 42255624\u2069' })}</span>
                </li>
                <li className="flex items-start">
                  <span className="me-2">•</span>
                  <span>{cancellationPolicySummary(locale)}</span>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* View Tour Button */}
        {booking.tour.slug && (
          <div className="mt-6">
            <button
              onClick={() => booking.tour.slug && router.push(contentPath('tour', booking.tour.slug, (booking.tour as { urlType?: string }).urlType))}
              className="w-full px-6 py-4 bg-blue-600 text-white rounded-2xl hover:bg-blue-700 transition-colors font-semibold text-lg shadow-sm"
            >
              {t('detail.viewTour')}
            </button>
          </div>
        )}
      </div>

      {/* Cancel Modal */}
      {showCancelModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6">
            <h3 className="text-xl font-bold text-slate-900 mb-4">{t('detail.cancel')}</h3>
            <p className="text-slate-600 mb-4">
              {t('detail.cancelQuestion')}
            </p>
            
            <div className="mb-4">
              <label className="block text-sm font-medium text-slate-700 mb-2">
                {t('detail.reason')}
              </label>
              <textarea
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder={t('detail.reasonPlaceholder')}
                className="w-full px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-transparent resize-none"
                rows={3}
                maxLength={500}
              />
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setShowCancelModal(false)}
                disabled={cancelling}
                className="flex-1 px-4 py-2 border border-slate-300 text-slate-700 rounded-full hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                {t('detail.keep')}
              </button>
              <button
                onClick={handleCancelBooking}
                disabled={cancelling}
                className="flex-1 px-4 py-2 bg-red-600 text-white rounded-full hover:bg-red-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {cancelling ? (
                  <>
                    <RefreshCw size={16} className="animate-spin" />
                    {t('detail.cancelling')}
                  </>
                ) : (
                  t('detail.cancel')
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default UserBookingDetailPage;
