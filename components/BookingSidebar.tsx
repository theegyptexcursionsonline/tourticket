'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef, useLayoutEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useRouter } from '@/i18n/routing';
import Image from 'next/image';
import {
  X, ArrowRight, ArrowLeft, Calendar, ShoppingCart, CreditCard,
  Loader2, Clock, User, Users, Plus, Minus, Check, Languages,
  ChevronDown, ChevronLeft, ChevronRight, Star, MapPin, Shield,
  Heart, Camera, Car, Gift, Sparkles, TrendingUp, CheckCircle,
  Coffee, Calculator, BadgeDollarSign, Edit,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslations } from 'next-intl';
import { useCart } from '@/hooks/useCart';
import { useSettings } from '@/hooks/useSettings';
import { futureDepartureSlots, isFutureDeparture } from '@/lib/revenue/departureSchedule';
import { toDateOnlyString } from '@/utils/date';
import { useLocale } from 'next-intl';
import { formatDuration, formatLanguageList } from '@/lib/i18n/displayValues';
import { calendarMonthTitle, calendarWeekdayNames } from '@/lib/i18n/bookingDates';
import { isRTL } from '@/i18n/config';
import type { CartItem } from '@/types';
import { CANCELLATION_POLICY_SUMMARY } from '@/lib/bookings/cancellationPolicy';
import { loadCurrentBookingOptions } from '@/lib/bookings/liveBookingOptions';
import { PRICE_UNIT_KEYS } from '@/lib/pricing/priceUnitKeys';
import { bookableTripPrice, customerPriceUnit, effectiveOptionPrice, effectiveTourPrice, isRealPrice, percentageOff } from '@/lib/pricing/effectivePrice';
import { effectiveSlotGuestPrices, guestPricedSubtotal } from '@/lib/revenue/guestPrices';
import { ADD_ON_QUANTITY_VERSION, isPerPersonAddOn } from '@/lib/checkout/addOnPricing';
import { groupAvailableAddOns, isAddOnAvailableForOption, normalizedBookingOptionKeys } from '@/lib/bookings/addOnAvailability';
import { difficultyLabel } from '@/lib/bookings/bookingOptionLabels';
import { capacityMessage, unitCountMessage, unitLabelKey } from '@/lib/bookings/unitMessages';
import {
  capacityAvailability,
  effectiveUnitSize,
  isUnitPricedType,
  unitCount,
  unitPricingForOption,
} from '@/lib/bookings/unitPricing';
import { provableRating, ratingLabel } from '@/lib/tours/ratingDisplay';
import { useModalBehavior } from '@/hooks/useModalBehavior';
import {
  bindTimeSlotsToOption,
  findSelectedBookingOption,
  isSelectedTimeSlot,
  nextAddOnSelectionQuantity,
  perPersonAddOnLimit,
  clampAddOnQuantity,
  clampSelectedPerPersonAddOns,
} from '@/lib/bookings/bookingSelection';

// Enhanced Types with database compatibility
interface Tour {
  bookingCutoffMinutes?: number;
  id?: string;
  _id?: string;
  pricingKey?: string;
  title: string;
  image: string;
  originalPrice?: number;
  discountPrice: number;
  discountPercent?: number;
  revenueGuestPrices?: { adult: number; child: number; infant: number };
  destination?: {
    _id: string;
    name: string;
    slug?: string;
  } | string;
  duration?: string;
  rating?: number;
  bookings?: number;
  reviews?: number;
  description?: string;
  longDescription?: string;
  slug?: string;
  maxGroupSize?: number;
  highlights?: string[];
  includes?: string[];
  whatsIncluded?: string[];
  whatsNotIncluded?: string[];
  bookingOptions?: BookingOption[];
  addOns?: AddOnTour[];
  location?: {
    lat: number;
    lng: number;
    address: string;
  } | string;
  difficulty?: 'Easy' | 'Moderate' | 'Challenging';
  category?: {
    _id: string;
    name: string;
    slug?: string;
  } | string;
  tags?: string[];
  isFeatured?: boolean;
  availability?: {
    type: string;
    availableDays: number[];
    slots: { time: string; capacity: number; price?: number; guestPrices?: { child?: number; infant?: number } }[];
    blockedDates?: string[];
    startDate?: string;
    endDate?: string;
    specificDates?: string[];
  };
  cancellationPolicy?: string;
  languages?: string[];
  operatedBy?: string;
  meetingPoint?: string;
}

interface BookingOption {
  id?: string;
  _id?: string;
  pricingKey?: string;
  type: string;
  label: string;
  price: number;
  guestPrices?: { adult: number; child: number; infant: number };
  originalPrice?: number;
  minCapacity?: number | null;
  maxCapacity?: number | null;
  description?: string;
  duration?: string;
  languages?: string[];
  highlights?: string[];
  included?: string[];
  groupSize?: string;
  difficulty?: string;
  badge?: string;
  discount?: number;
  isRecommended?: boolean;
  applyTourDiscount?: boolean;
  /** Server-shaped TimeSlots from the options API, or raw model subdocs
   *  ({time, capacity, price}) when falling back to the embedded tour. */
  timeSlots?: Array<{ id?: string; time: string; capacity?: number; available?: number; price?: number; originalPrice?: number; isPopular?: boolean; guestPrices?: { adult: number; child: number; infant: number } }>;
  title?: string;
}

interface TimeSlot {
  id: string;
  optionId?: string;
  time: string;
  available: number;
  price: number;
  isPopular?: boolean;
  originalAvailable?: number;
  discount?: number;
  guestPrices?: { adult: number; child: number; infant: number };
  priceVersion?: number;
  priceExecutionId?: string | null;
  priceOverrideId?: string | null;
  priceSource?: 'catalogue' | 'override';
  originalPrice?: number;
}

interface AddOnTour {
  id: string;
  _id?: string;
  name?: string;
  title?: string;
  duration?: string;
  languages?: string[];
  description: string;
  price: number;
  originalPrice?: number;
  availableTimes?: string[];
  required?: boolean;
  maxQuantity?: number;
  popular?: boolean;
  category?: 'Transport' | 'Photography' | 'Food' | 'Experience';
  icon?: React.ElementType;
  savings?: number;
  perGuest?: boolean;
  pricingMethod?: 'per_unit' | 'per_person';
  groupKey?: string;
  groupTitle?: string;
  bookingOptionKeys?: string[];
}

interface AvailabilityData {
  date: string;
  timeSlots: TimeSlot[];
  addOns: AddOnTour[];
  tourOptions: TourOption[];
  specialOffers?: SpecialOffer[];
}

interface TourOption {
  id: string;
  pricingKey?: string;
  type?: string;
  title: string;
  price: number;
  guestPrices?: { adult: number; child: number; infant: number };
  originalPrice?: number;
  /** Booking gates for unit-priced options; null/undefined = unrestricted. */
  minCapacity?: number | null;
  maxCapacity?: number | null;
  duration: string;
  languages: string[];
  description: string;
  timeSlots: TimeSlot[];
  highlights?: string[];
  included?: string[];
  groupSize?: string;
  difficulty?: string;
  badge?: string;
  discount?: number;
  isRecommended?: boolean;
  isStopSaleBlocked?: boolean;
  stopSaleReason?: string;
  /** No departure of this option carries a real price, so it cannot be booked online. */
  priceUnavailable?: boolean;
}

interface SpecialOffer {
  id: string;
  title: string;
  description: string;
  discount: number;
  validUntil: string;
  type: 'early-bird' | 'group' | 'seasonal';
}

interface StopSaleDayInfo {
  status: 'full' | 'partial';
  stoppedOptionIds: string[];
  reasons: Record<string, string>;
}

interface BookingData {
  selectedDate: Date | null;
  selectedTimeSlot: TimeSlot | null;
  adults: number;
  children: number;
  infants: number;
  selectedAddOns: { [key: string]: number };
  selectedLanguage: string;
  specialRequests?: string;
  contactInfo?: {
    email: string;
    phone: string;
  };
}

// The four built-in extra categories are interface words; any other category is
// the business's own text and is shown as written.
const ADD_ON_CATEGORY_KEYS: Record<string, string> = {
  Transport: 'booking.addOnCategoryTransport',
  Photography: 'booking.addOnCategoryPhotography',
  Food: 'booking.addOnCategoryFood',
  Experience: 'booking.addOnCategoryExperience',
};
export const addOnCategoryLabel = (category: string | undefined, t: (key: string) => string) =>
  category ? (ADD_ON_CATEGORY_KEYS[category] ? t(ADD_ON_CATEGORY_KEYS[category]) : category) : '';

const getAddOnIcon = (category: string) => {
  switch (category) {
    case 'Photography': return Camera;
    case 'Transport': return Car;
    case 'Food': return Coffee;
    default: return Gift;
  }
};

// No add-on fallback by design. These are sold and charged, so a tour whose
// operator configured none must offer none — the previous demo catalogue
// (photography / transfer / refreshments) was really billed to guests.

// Steps configuration
const STEPS = [
  { id: 1, title: 'booking.stepDateGuests', shortTitle: 'booking.stepShortDate', icon: Calendar },
  { id: 2, title: 'booking.tourOptions', shortTitle: 'booking.stepShortOptions', icon: Star },
  { id: 3, title: 'booking.stepEnhance', shortTitle: 'booking.stepShortEnhance', icon: Sparkles },
  { id: 4, title: 'booking.review', shortTitle: 'booking.stepShortReview', icon: CheckCircle },
];


const StepsIndicator: React.FC<{
  currentStep: number;
  onStepClick?: (step: number) => void;
  isClickable?: boolean;
}> = ({ currentStep, onStepClick, isClickable = false }) => {
  const t = useTranslations();
  const locale = useLocale();
  const rtl = isRTL(locale);
  const StepArrow = rtl ? ArrowLeft : ArrowRight;

  return (
    <div
      data-testid="booking-drawer-progress"
      className="relative z-20 flex-shrink-0 px-3 py-2 sm:px-4 sm:py-3 bg-white border-b border-gray-200"
    >
      <div className="grid grid-cols-7 items-center max-w-xl mx-auto gap-0">
        {STEPS.map((step, index) => {
          const isCompleted = step.id < currentStep;
          const isActive = step.id === currentStep;
          const isClickable_ = isClickable && (isCompleted || isActive);
          
          return (
            <React.Fragment key={step.id}>
              {/* Step Circle with Perfect Alignment */}
              <motion.button
                onClick={() => isClickable_ && onStepClick?.(step.id)}
                disabled={!isClickable_}
                className={`flex flex-col items-center justify-center group ${
                  isClickable_ ? 'cursor-pointer' : 'cursor-default'
                }`}
                whileHover={isClickable_ ? { scale: 1.05 } : {}}
                whileTap={isClickable_ ? { scale: 0.95 } : {}}
              >
                {/* Circle */}
                <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition-all duration-300 border-2 mb-1 ${
                  isCompleted
                    ? 'bg-green-600 text-white border-green-500 shadow-md'
                    : isActive
                    ? 'bg-red-600 text-white border-red-500 shadow-lg scale-110'
                    : 'bg-white text-gray-500 border-gray-300 shadow-sm'
                } ${isClickable_ ? 'group-hover:shadow-lg group-hover:scale-110' : ''}`}>
                  
                  {isCompleted ? (
                    <Check size={14} strokeWidth={3} />
                  ) : (
                    <step.icon size={14} strokeWidth={2} />
                  )}
                  
                  {isActive && (
                    <motion.div
                      className="absolute w-8 h-8 sm:w-9 sm:h-9 rounded-full border-2 border-red-400/50"
                      animate={{ scale: [1, 1.3, 1], opacity: [0.8, 0, 0.8] }}
                      transition={{ duration: 1.8, repeat: Infinity }}
                    />
                  )}
                </div>

                {/* Text Below - Ultra Compact */}
                <div className="text-center">
                  <div className={`text-xs font-medium leading-tight ${
                    isActive || isCompleted ? 'text-gray-800' : 'text-gray-500'
                  }`}>
                    <div className="sm:hidden text-xs">{t(step.shortTitle)}</div>
                    <div className="hidden sm:block text-xs">{t(step.title)}</div>
                  </div>
                  <div className={`hidden sm:block text-xs mt-0.5 ${
                    isActive ? 'text-red-600' : isCompleted ? 'text-green-600' : 'text-gray-400'
                  }`}>
                    {isActive ? t('booking.stepCurrent') : isCompleted ? t('booking.stepDone') : t('booking.stepNext')}
                  </div>
                </div>
              </motion.button>

              {/* Arrow in Grid */}
              {index < STEPS.length - 1 && (
                <div className="flex justify-center">
                  <StepArrow
                    size={16} 
                    className={`${isCompleted ? 'text-green-500' : 'text-gray-300'} transition-colors duration-300`}
                    strokeWidth={2}
                  />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

function egyptCalendarDate() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const value = (type: string) => Number(parts.find(part => part.type === type)?.value);
  return new Date(value('year'), value('month') - 1, value('day'));
}

// Enhanced Calendar Component with availability indicators
export const CalendarWidget: React.FC<{
  selectedDate: Date | null;
  onDateSelect: (date: Date) => void;
  availabilityData?: { [key: string]: 'high' | 'medium' | 'low' | 'full' };
  availableDays?: number[]; // 0-6 for Sunday-Saturday
  // When false, stop-sale data hasn't been fetched yet. We suppress the
  // colored availability dots + click handling during that window so a
  // stop-saled date doesn't briefly render as "available" before flipping
  // to "Unavailable" once the overlay loads.
  hasLoadedStopSales?: boolean;
  stopSaleLoadFailed?: boolean;
  onRetryStopSales?: () => void;
  onMonthChange?: (month: Date) => void;
  visibleMonth?: Date;
}> = ({ selectedDate, onDateSelect, availabilityData = {}, availableDays, hasLoadedStopSales = true, stopSaleLoadFailed = false, onRetryStopSales, onMonthChange, visibleMonth }) => {
  const t = useTranslations();
  const locale = useLocale();
  const rtl = isRTL(locale);
  const PrevMonthIcon = rtl ? ChevronRight : ChevronLeft;
  const NextMonthIcon = rtl ? ChevronLeft : ChevronRight;
  const [currentMonth, setCurrentMonth] = useState(() => visibleMonth || egyptCalendarDate());

  const daysInMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0).getDate();
  const firstDayOfMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1).getDay();
  const today = egyptCalendarDate();

  // Month and weekday names follow the page language (calendarMonthTitle).
  const dayNames = calendarWeekdayNames(locale);
  const nextAvailableKey = Object.keys(availabilityData).sort().find(key =>
    key >= toDateOnlyString(today) && availabilityData[key] !== 'full'
    && (!availableDays?.length || availableDays.includes(new Date(`${key}T12:00:00`).getDay()))
    && key.startsWith(`${currentMonth.getFullYear()}-${String(currentMonth.getMonth() + 1).padStart(2, '0')}`));


  const navigateMonth = (direction: 'prev' | 'next') => {
    const nextMonth = new Date(currentMonth);
    nextMonth.setDate(1);
    nextMonth.setMonth(currentMonth.getMonth() + (direction === 'prev' ? -1 : 1));
    setCurrentMonth(nextMonth);
    onMonthChange?.(nextMonth);
  };

  const getAvailabilityColor = (availability: string) => {
    switch (availability) {
      case 'high': return 'bg-green-100 border-green-300 text-green-800';
      case 'medium': return 'bg-green-100 border-green-300 text-green-800';
      case 'low': return 'bg-green-100 border-green-300 text-green-800';
      case 'full': return 'bg-red-100 border-red-300 text-red-800 cursor-not-allowed';
      default: return 'bg-gray-50 border-gray-200 text-gray-700';
    }
  };

  const renderCalendarDays = () => {
    const days = [];

    // Previous month's trailing days
    for (let i = 0; i < firstDayOfMonth; i++) {
      const prevMonth = new Date(currentMonth);
      prevMonth.setMonth(currentMonth.getMonth() - 1);
      const prevMonthDays = new Date(prevMonth.getFullYear(), prevMonth.getMonth() + 1, 0).getDate();
      const day = prevMonthDays - firstDayOfMonth + i + 1;

      days.push(
        <div key={`prev-${day}`} className="w-10 h-10 text-sm text-gray-300 flex items-center justify-center">
          {day}
        </div>
      );
    }

    // Current month days
    for (let day = 1; day <= daysInMonth; day++) {
      const currentDate = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
      const isToday = currentDate.toDateString() === today.toDateString();
      const isSelected = selectedDate && currentDate.toDateString() === selectedDate.toDateString();
      const isPast = currentDate < today && !isToday;
      const dateKey = toDateOnlyString(currentDate);
      const availability = availabilityData[dateKey];
      const isFull = availability === 'full';

      // Check if day of week is available (if availableDays is provided)
      const dayOfWeek = currentDate.getDay();
      const isDayUnavailable = availableDays && availableDays.length > 0 && !availableDays.includes(dayOfWeek);
      const isUnavailable = isPast || isFull || isDayUnavailable || !availability;

      const unavailableTitle = isPast
        ? undefined
        : isFull || isDayUnavailable
        ? t('booking.unavailable')
        : undefined;

      days.push(
        <motion.button
          key={day}
          onClick={() => !isUnavailable && onDateSelect(currentDate)}
          disabled={isUnavailable}
          aria-pressed={Boolean(isSelected && !isUnavailable)}
          aria-current={isToday ? 'date' : undefined}
          title={unavailableTitle}
          aria-label={unavailableTitle ? `${day} — ${unavailableTitle}` : String(day)}
          whileHover={{ scale: isUnavailable ? 1 : 1.1 }}
          whileTap={{ scale: isUnavailable ? 1 : 0.95 }}
          className={`relative w-10 h-10 text-sm rounded-full border-2 transition-all font-medium ${
            isSelected && !isUnavailable
              ? 'bg-gradient-to-br from-red-500 to-orange-600 text-white border-red-600 shadow-lg scale-110'
              : isToday && !isUnavailable
              ? 'bg-gradient-to-br from-red-100 to-red-200 text-red-700 border-red-300 font-bold'
              : isUnavailable
              ? 'text-gray-400 bg-gray-50 border-gray-200 cursor-not-allowed line-through'
              : availability
              ? getAvailabilityColor(availability) + ' hover:scale-105'
              : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300 hover:scale-105'
          }`}
        >
          {day}
          {availability && !isUnavailable && (
            <div className={`absolute -bottom-1 left-1/2 transform -translate-x-1/2 w-2 h-2 rounded-full ${
              'bg-green-400'
            }`} />
          )}
        </motion.button>
      );
    }

    return days;
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-white rounded-2xl shadow-xl border border-gray-100 p-4 sm:p-6"
    >
      {/* Calendar Header */}
      <div className="flex items-center justify-between mb-4 sm:mb-6">
        <div>
          <h3 className="text-lg sm:text-xl font-bold text-gray-800">
            {calendarMonthTitle(currentMonth, locale)}
          </h3>
          <p className="text-xs sm:text-sm text-gray-500 mt-1">{t('booking.selectAdventureDate')}</p>
        </div>
        <div className="flex gap-2">
          <motion.button
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            aria-label={t('booking.previousMonth')}
            onClick={() => navigateMonth('prev')}
            className="p-2 hover:bg-gray-100 rounded-full transition-colors"
          >
            <PrevMonthIcon size={20} className="text-gray-600" />
          </motion.button>
          <motion.button
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            aria-label={t('booking.nextMonth')}
            onClick={() => navigateMonth('next')}
            className="p-2 hover:bg-gray-100 rounded-full transition-colors"
          >
            <NextMonthIcon size={20} className="text-gray-600" />
          </motion.button>
        </div>
      </div>

      {hasLoadedStopSales && stopSaleLoadFailed ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-center">
          <p className="text-sm font-semibold text-amber-900">We couldn&apos;t confirm live availability</p>
          <p className="mt-1 text-xs text-amber-800">
            {t('booking.availabilityUnknown')}
          </p>
          {onRetryStopSales && (
            <button
              type="button"
              onClick={onRetryStopSales}
              className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-full bg-amber-600 px-5 text-sm font-bold text-white hover:bg-amber-700"
            >
              {t('common.tryAgain')}
            </button>
          )}
        </div>
      ) : hasLoadedStopSales ? (
        <>
          {/* Availability Legend - Mobile Friendly */}
          <div className="flex items-center justify-center gap-2 sm:gap-4 mb-4 text-xs">
            <div className="flex items-center gap-1">
              <div className="w-3 h-3 rounded-full bg-green-400"></div>
              <span className="text-gray-600">{t('booking.available')}</span>
            </div>
            <div className="flex items-center gap-1">
              <div className="w-3 h-3 rounded-full bg-red-400"></div>
              <span className="text-gray-600">{t('booking.unavailable')}</span>
            </div>
          </div>

          <p role="status" className="mb-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{availabilityData[toDateOnlyString(today)] === 'full' ? t('booking.noDeparturesToday') : t('booking.unavailableDatesNote')}</p>
          {nextAvailableKey && (
            <button type="button" className="mb-3 w-full rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700" onClick={() => {
              const [year, month, day] = nextAvailableKey.split('-').map(Number);
              onDateSelect(new Date(year, month - 1, day));
            }}>{t('booking.nextAvailableDate', { date: new Date(`${nextAvailableKey}T12:00:00`).toLocaleDateString(`${locale}-u-nu-latn`, { day: 'numeric', month: 'short' }) })}</button>
          )}
          {!nextAvailableKey && <p className="mb-3 text-xs text-slate-600">{t('booking.noDeparturesThisMonth')}</p>}
          {/* Day names */}
          <div className="grid grid-cols-7 gap-1 mb-3">
            {dayNames.map(day => (
              <div key={day} className="text-center text-xs font-semibold text-gray-500 py-2">
                {day}
              </div>
            ))}
          </div>

          {/* Calendar grid */}
          <div className="grid grid-cols-7 gap-1">
            {renderCalendarDays()}
          </div>
        </>
      ) : (
        // Full-calendar skeleton while stop-sale state is loading. We
        // deliberately hide the legend (meaningless without data) and render
        // one pulsing circle per day cell so the whole calendar reads as
        // "loading" rather than showing partial, potentially wrong state.
        <div aria-busy="true" aria-label={t('booking.loadingAvailability')}>
          <div className="flex items-center justify-center gap-2 sm:gap-4 mb-4">
            <div className="h-3 w-56 bg-gray-100 rounded-full animate-pulse" />
          </div>
          <div className="grid grid-cols-7 gap-1 mb-3">
            {dayNames.map(day => (
              <div key={day} className="text-center text-xs font-semibold text-gray-300 py-2">
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: 42 }).map((_, i) => (
              <div key={i} className="flex items-center justify-center">
                <div className="w-10 h-10 rounded-full bg-gray-100 animate-pulse" />
              </div>
            ))}
          </div>
        </div>
      )}
    </motion.div>
  );
};

export type OptionQuote = {
  /** The start time every figure for this option is taken from. */
  slot: TimeSlot | undefined;
  /** Adult price quoted for the option; null when it has no real price. */
  price: number | null;
  /** Several bookable prices and none picked: the figure is the lowest, read "From". */
  isFrom: boolean;
};

/**
 * Which start time an option is quoted at. Once the customer picks one of its
 * start times, that one: it is what checkout charges. Before a pick, the
 * lowest real price among start times with places left (all start times when
 * none has places), so the card and the footer quote the same figure as the
 * page heading, which is the lowest bookable price of the trip. Equal prices
 * keep the earliest start time. Display only: nothing here changes a charge.
 */
export function optionQuote(
  option: Pick<TourOption, 'id' | 'price' | 'priceUnavailable' | 'timeSlots'>,
  selectedTimeSlot: TimeSlot | null | undefined,
): OptionQuote {
  const picked = option.timeSlots.find((timeSlot) => isSelectedTimeSlot(selectedTimeSlot ?? null, option.id, timeSlot.id));
  if (picked) return { slot: picked, price: isRealPrice(picked.price) ? picked.price : null, isFrom: false };
  if (option.priceUnavailable) return { slot: undefined, price: null, isFrom: false };
  const priced = option.timeSlots.filter((timeSlot) => isRealPrice(timeSlot.price));
  const bookable = priced.filter((timeSlot) => timeSlot.available > 0);
  const pool = bookable.length > 0 ? bookable : priced;
  if (pool.length === 0) {
    // No start time left to quote (for example every one has passed today):
    // the own price of the option, when it has one.
    return { slot: undefined, price: isRealPrice(option.price) ? option.price : null, isFrom: false };
  }
  const lowest = pool.reduce((best, timeSlot) => (timeSlot.price < best.price ? timeSlot : best));
  return { slot: lowest, price: lowest.price, isFrom: new Set(pool.map((timeSlot) => timeSlot.price)).size > 1 };
}

/**
 * What an option is quoted at in the running total before a departure is
 * picked: the same start time its card quotes (optionQuote). null when it has
 * no real price: such an option is not an estimate of anything, and counting
 * it made the footer read $0.00 beside a priced option.
 */
export function optionEstimatePrice(option: Pick<TourOption, 'price' | 'priceUnavailable' | 'timeSlots'> & { id?: string }): number | null {
  return optionQuote({ id: option.id ?? '', ...option }, null).price;
}

/**
 * The figures an option card prints for a party, from the start time its
 * quote names. The footer estimate uses the same figures, so the two agree.
 */
export function optionCardFigures(
  option: Pick<TourOption, 'price' | 'originalPrice' | 'guestPrices' | 'type' | 'minCapacity' | 'maxCapacity'>,
  quote: Pick<OptionQuote, 'slot'>,
  adults: number,
  childCount: number,
  infantCount: number,
) {
  const representativeSlot = quote.slot;
  const basePrice = representativeSlot?.price ?? option.price;
  // Child price comes from the guest prices of the slot; when the operator
  // set none, half the adult price is not a guess — it is what checkout
  // charges (effectiveSlotGuestPrices).
  const cardGuestPrices = representativeSlot?.guestPrices
    ?? effectiveSlotGuestPrices({ adult: basePrice, base: option.guestPrices });
  // Per Couple/Family/Group options charge whole units rounded UP over the
  // total participant count — never price-per-participant (client sheet
  // 2026-08-20: a per-group price was being multiplied per guest).
  const units = isUnitPricedType(option.type)
    ? unitCount(adults + childCount + infantCount, effectiveUnitSize(option))
    : null;
  const subtotal = units !== null
    ? units * basePrice
    : guestPricedSubtotal(cardGuestPrices, adults, childCount, infantCount);
  // A struck-through price needs a real compare-at: the original price of
  // the option above its own price, else the original price of the start
  // time. A start time that is simply cheaper than the option base is not
  // a discount and must not read as "was $29.78".
  const optionCompareAt = isRealPrice(option.price) && isRealPrice(option.originalPrice) && option.originalPrice > option.price
    ? option.originalPrice
    : null;
  const compareAt = optionCompareAt
    ?? (representativeSlot && isRealPrice(representativeSlot.originalPrice) && representativeSlot.originalPrice > basePrice ? representativeSlot.originalPrice : null);
  const originalSubtotal = compareAt !== null
    ? (units !== null
      ? units * compareAt
      : subtotal
        + (adults * (compareAt - basePrice))
        + (childCount * (compareAt - basePrice) * 0.5))
    : subtotal;
  return { basePrice, cardGuestPrices, units, subtotal, originalSubtotal };
}

/** "2 Adults, 1 Child", in the visitor's language. */
function partyWords(adults: number, children: number, infants: number, t: (key: string) => string, locale: string): string {
  return [
    `${adults} ${adults === 1 ? t('booking.adult') : t('booking.adults')}`,
    children > 0 ? `${children} ${children === 1 ? t('booking.child') : t('booking.children')}` : null,
    infants > 0 ? `${infants} ${infants === 1 ? t('booking.infant') : t('booking.infants')}` : null,
  ].filter(Boolean).join(isRTL(locale) ? '، ' : ', ');
}

/** The small "From" line above a price that is the lowest of several. */
export const FromPriceLabel: React.FC<{ className?: string }> = ({ className = '' }) => {
  const t = useTranslations();
  return (
    <span data-testid="price-from-label" className={`block text-[10px] font-medium text-gray-500 leading-tight first-letter:uppercase ${className}`}>
      {t('price.from')}
    </span>
  );
};

/**
 * The money line in the drawer footer. A total that is not a real price (no
 * priced option chosen or estimable yet) is never printed as $0.00; the
 * customer is asked to choose an option instead.
 */
export const BookingFooterTotal: React.FC<{ total: number; totalSavings: number; isFrom?: boolean }> = ({ total, totalSavings, isFrom = false }) => {
  const t = useTranslations();
  const { formatPrice } = useSettings();
  if (!isRealPrice(total)) {
    return (
      <div data-testid="booking-footer-total" data-total-state="choose-option" className="min-w-0 pr-2">
        <span className="block text-sm font-semibold text-gray-700 leading-snug">{t('booking.chooseOptionForTotal')}</span>
      </div>
    );
  }
  return (
    <div data-testid="booking-footer-total" data-total-state="priced" data-total-from={isFrom ? 'true' : undefined}>
      {isFrom && <FromPriceLabel className="text-xs" />}
      <span className="block font-bold text-lg text-red-600">{formatPrice(total)}</span>
      <span className="text-xs text-gray-500">
        {t('booking.totalPrice')} {totalSavings > 0 && `(${t('booking.saveAmount', { amount: formatPrice(totalSavings) })})`}
      </span>
    </div>
  );
};

/** A message already in the visitor's words; any other error is told in general terms. */
class CustomerNotice extends Error {}

export const TourOptionCard: React.FC<{
  option: TourOption;
  onSelect: (timeSlot: TimeSlot) => void;
  selectedTimeSlot: TimeSlot | null;
  adults: number;
  childCount: number;
  infantCount: number;
  tour: Tour; // Added tour prop
  /** Several options on screen: each card collapses to its summary. */
  collapsible?: boolean;
  expanded?: boolean;
  onToggleExpanded?: () => void;
}> = ({ option, onSelect, selectedTimeSlot, adults, childCount, infantCount, tour, collapsible = false, expanded = true, onToggleExpanded }) => {
  const t = useTranslations();
  const locale = useLocale();
  const { formatPrice } = useSettings();
  const [descExpanded, setDescExpanded] = useState(false);
  const [descOverflows, setDescOverflows] = useState(false);
  const descRef = useRef<HTMLParagraphElement>(null);
  const departureRef = useRef<HTMLDivElement>(null);
  const scrollOnExpand = useRef(false);
  const toggleExpanded = () => {
    scrollOnExpand.current = !expanded;
    onToggleExpanded?.();
  };

  // Only a customer opening this card moves the drawer. Initial rendering,
  // availability refreshes and closing a card must not steal scroll or focus.
  useLayoutEffect(() => {
    if (!expanded || !scrollOnExpand.current) return;
    scrollOnExpand.current = false;
    const frame = requestAnimationFrame(() => {
      const target = departureRef.current;
      const region = target?.closest<HTMLElement>("[data-testid='booking-drawer-scroll-region']");
      if (!target || !region) return;
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      // The region sits between the drawer header and footer; scroll only it,
      // keeping the section below its edge guards without moving the page.
      region.scrollTo({
        top: Math.max(0, region.scrollTop + target.getBoundingClientRect().top - region.getBoundingClientRect().top - 16),
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [expanded]);

  // Only offer "Read more" when the clamped text is actually cut off. A card
  // that mounts collapsed sits inside a hidden subtree where every box is
  // 0px, so the measurement must repeat once the card is actually shown
  // (client report, EEO sheet 2026-08-24: "descriptions do not expand").
  useEffect(() => {
    const el = descRef.current;
    // Keep the overflow fact while the full description is open; measuring
    // the unclamped box would otherwise flip it to false and remove the
    // "Show less" control immediately after expansion.
    if (!el || !expanded || descExpanded) return;
    const measure = () => setDescOverflows(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [option.description, expanded, descExpanded]);

  // Departures can be priced differently (08:00 $69.17 vs 10:00 $222.89 on
  // the same option), so once the customer picks one, every figure on this
  // card follows THAT slot — which is also what checkout charges. Before a
  // pick, the lowest bookable price of the option represents it, read "From" when
  // its start times are priced differently (optionQuote), so the card agrees
  // with the page heading and the footer.
  const selectedSlotForOption = option.timeSlots.find((timeSlot) =>
    isSelectedTimeSlot(selectedTimeSlot, option.id, timeSlot.id));
  const quote = optionQuote(option, selectedTimeSlot);
  const { basePrice, cardGuestPrices, subtotal, originalSubtotal } = optionCardFigures(option, quote, adults, childCount, infantCount);
  // Child price comes from the slot's own guest prices (optionCardFigures).
  const childPrice = cardGuestPrices.child;
  const infantPrice = cardGuestPrices.infant;
  const totalParticipants = adults + childCount + infantCount;
  const isUnitPriced = isUnitPricedType(option.type);
  const units = isUnitPriced ? unitCount(totalParticipants, effectiveUnitSize(option)) : null;
  const savings = originalSubtotal - subtotal;
  // Availability gates: disabled until the group meets the option's minimum,
  // and again past its maximum (client rule).
  const capacity = capacityAvailability(option, totalParticipants);
  const capacityBlocked = !capacity.available;
  const blockedMessage = capacityMessage(capacity);

  // Use real tour data instead of hardcoded values
  const provenRating = provableRating(tour.rating, tour.reviews);
  const totalBookings = tour.bookings || tour.reviews || 0;
  // Shown only when a limit is really set (it fell back to an invented 15).
  const maxParticipants = option.maxCapacity || tour.maxGroupSize || null;
  const hasAvailableSlots = option.timeSlots.some((timeSlot) => timeSlot.available > 0);
  // One departure stays an inline chip; several move into a dropdown so a
  // long timetable cannot bury the other options.
  const usesSlotDropdown = option.timeSlots.length > 1;
  const [slotMenuOpen, setSlotMenuOpen] = useState(false);
  const bookableSlotCount = option.timeSlots.filter((timeSlot) => timeSlot.available > 0).length;
  // A collapsed card shows only its summary (title, badges, specs, price);
  // everything below opens on click.
  const isOpen = !collapsible || expanded;
  const headerId = `option-header-${option.id}`;
  const bodyId = `option-body-${option.id}`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      className={`relative border-2 rounded-xl p-3 transition-all cursor-pointer bg-white hover:shadow-md ${
        option.isRecommended
          ? 'border-red-400 bg-gradient-to-br from-red-50 to-orange-50 ring-1 ring-red-200 shadow-sm'
          : 'border-gray-200 hover:border-red-300 hover:bg-gray-50'
      }`}
      whileHover={{ scale: 1.01 }}
    >
      {/* Header with Badges — the whole summary is the expand/collapse control */}
      <div
        {...(collapsible
          ? {
              id: headerId,
              role: 'button' as const,
              tabIndex: 0,
              'aria-expanded': isOpen,
              'aria-controls': bodyId,
              onClick: toggleExpanded,
              onKeyDown: (event: React.KeyboardEvent) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  toggleExpanded();
                }
              },
            }
          : {})}
        className={collapsible ? 'rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400' : undefined}
      >
      <div className="flex items-start justify-between mb-2 gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
            {option.isRecommended && (
              <span className="bg-gradient-to-r from-red-600 to-orange-600 text-white px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 shadow-sm">
                <Sparkles size={10} />
                {option.badge || t('booking.recommended')}
              </span>
            )}
            {Boolean(option.discount && option.discount > 0) && (
              <span className="bg-gradient-to-r from-green-600 to-emerald-600 text-white px-2 py-0.5 rounded-full text-[10px] font-bold shadow-sm">
                {t('price.save')} {option.discount}%
              </span>
            )}
          </div>

          <h3 className="text-sm font-bold text-gray-900 leading-tight mb-1.5">
            {option.title}
          </h3>

          {/* Rating and Bookings Row */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {provenRating && (
              <div className="flex items-center gap-1 bg-gray-100 px-2 py-0.5 rounded-full">
                <Star size={11} className="text-yellow-500 fill-yellow-500" />
                <span className="text-xs font-semibold text-gray-800">{provenRating.rating}</span>
              </div>
            )}
            {totalBookings > 0 && (
              <div className="flex items-center gap-1 bg-gray-100 px-2 py-0.5 rounded-full">
                <Users size={11} className="text-blue-500" />
                <span className="text-xs font-medium text-gray-700">{totalBookings.toLocaleString()} booked</span>
              </div>
            )}
            {maxParticipants !== null && (
              <div className="flex items-center gap-1 bg-gray-100 px-2 py-0.5 rounded-full">
                <User size={11} className="text-purple-500" />
                <span className="text-xs font-medium text-gray-700">{t('tourCard.max')} {maxParticipants}</span>
              </div>
            )}
          </div>
        </div>

        {/* Price Section */}
        {option.priceUnavailable ? (
        <div className="flex-shrink-0 text-right bg-gray-50 rounded-xl px-2.5 py-2 w-[96px] sm:w-[104px]" data-price-state="on-request">
          <div className="text-xs font-bold text-slate-700 leading-tight">{t('price.onRequest')}</div>
        </div>
        ) : (
        <div className="flex-shrink-0 text-right bg-gray-50 rounded-xl px-2.5 py-2 w-[96px] sm:w-[104px]" data-price-state={quote.isFrom ? 'from' : 'exact'}>
          {quote.isFrom && <FromPriceLabel />}
          {originalSubtotal > subtotal && (
            <div className="text-xs text-gray-400 line-through whitespace-nowrap">
              {formatPrice(originalSubtotal)}
            </div>
          )}
          <div className="text-base font-bold text-red-600 whitespace-nowrap leading-tight">
            {formatPrice(subtotal)}
          </div>
          <div className="text-[10px] text-gray-500 whitespace-nowrap">
            {t('price.totalPrice')}
          </div>
        </div>
        )}
      </div>

      {/* Specs Row */}
      <div className="flex items-center gap-3 text-xs text-gray-600 mb-2 bg-gray-50 rounded-full px-3 py-1.5">
        {option.duration ? (
          <div className="flex items-center gap-1.5">
            <Clock size={13} className="text-red-500" />
            <span className="font-medium">{formatDuration(option.duration, locale)}</span>
          </div>
        ) : null}
        {option.languages.length > 0 && (
          <div className="flex items-center gap-1.5">
            <Languages size={13} className="text-green-500" />
            <span className="font-medium">{formatLanguageList(option.languages.slice(0, 2), locale)}</span>
            {option.languages.length > 2 && (
              <span className="text-[10px] bg-gray-200 px-1 py-0.5 rounded-full">
                +{option.languages.length - 2}
              </span>
            )}
          </div>
        )}
        {option.difficulty && (
          <div className="flex items-center gap-1.5">
            <TrendingUp size={13} className="text-orange-500" />
            <span className="font-medium">{difficultyLabel(option.difficulty, t)}</span>
          </div>
        )}
        {collapsible && (
          <div className={`ms-auto flex items-center gap-1 text-[11px] font-semibold ${option.priceUnavailable ? 'text-slate-600' : 'text-red-600'}`}>
            {/* An option with no price has no time to select: its toggle only
                opens the description, so it must not read "Select Time". */}
            {isOpen ? t('common.showLess') : option.priceUnavailable ? t('common.readMore') : t('booking.selectTime')}
            <ChevronDown size={14} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </div>
        )}
      </div>
      </div>

      {/* No real price on any departure: explain it on the card itself, so the
          collapsed summary already says it cannot be booked online. Kept out of
          the expand control so it is read as a note, not as part of a button. */}
      {option.priceUnavailable && (
        <div role="status" data-testid="option-price-unavailable" className="mb-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          {t('booking.optionPriceUnavailable')}
        </div>
      )}

      <div id={bodyId} hidden={!isOpen}>
      {/* Description */}
      {option.description && (
        <div className="mb-2 bg-white rounded-xl border border-gray-100">
          <div className="relative">
            <p
              ref={descRef}
              className={`text-xs text-gray-700 leading-relaxed px-3 pt-2 ${descExpanded ? 'pb-1' : 'pb-2 line-clamp-2'}`}
            >
              {option.description}
            </p>
            {!descExpanded && descOverflows && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-white to-transparent rounded-b-xl" />
            )}
          </div>
          {descOverflows && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setDescExpanded((prev) => !prev);
              }}
              className="flex items-center gap-1 px-3 pb-2 text-[11px] font-semibold text-red-600 hover:text-red-700"
            >
              {descExpanded ? t('common.showLess') : t('common.readMore')}
              <ChevronDown
                size={12}
                className={`transition-transform ${descExpanded ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>
      )}

      {/* Highlights */}
      {option.highlights && option.highlights.length > 0 && (
        <div className="mb-2">
          <h4 className="font-semibold text-gray-800 text-xs mb-1">{t('booking.whatsIncluded')}</h4>
          <div className="grid grid-cols-1 gap-1">
            {option.highlights.slice(0, 3).map((highlight, index) => (
              <div key={index} className="flex items-center gap-1.5 bg-green-50 rounded-full px-2.5 py-1">
                <CheckCircle size={12} className="text-green-600 flex-shrink-0" />
                <span className="text-xs text-gray-800 font-medium">{highlight}</span>
              </div>
            ))}
            {option.highlights.length > 3 && (
              <div className="text-xs text-red-600 font-medium bg-red-50 rounded-full px-2.5 py-1 text-center">
                +{option.highlights.length - 3} {t('booking.moreBenefits')}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Price Summary */}
      {!option.priceUnavailable && (
      <div className="bg-gradient-to-r from-gray-50 to-gray-100 rounded-xl px-3 py-2 mb-2 border border-gray-200">
        <div className="flex justify-between items-center text-xs mb-1">
          <span className="text-gray-700 font-medium">
            {partyWords(adults, childCount, infantCount, t, locale)}
          </span>
          {savings > 0 && (
            <span className="text-green-600 font-bold bg-green-100 px-1.5 py-0.5 rounded-full text-[10px]">
              {t('price.save')} {formatPrice(savings)}
            </span>
          )}
        </div>
        <div className="flex justify-between items-end gap-2">
          {isUnitPriced ? (
            <span className="text-gray-600 text-xs first-letter:uppercase">
              {t(unitLabelKey(option.type))}: {formatPrice(basePrice)}
              {units !== null && ` · ${t(...unitCountMessage(option.type, units))}`}
            </span>
          ) : (
            // Per-person options quote both rates, and both follow the
            // selected departure (client request 2026-08-21).
            <span className="text-gray-600 text-xs">
              <span className="block">{t('booking.perAdultRate', { price: formatPrice(basePrice) })}</span>
              <span className="block">{t('booking.perChildRate', { price: formatPrice(childPrice) })}</span>
              <span className="block">{t('booking.perInfantRate', { price: formatPrice(infantPrice) })}</span>
            </span>
          )}
          <span className="text-sm font-bold text-gray-900">{formatPrice(subtotal)}</span>
        </div>
      </div>
      )}

      {/* Time Slots */}
      {!option.priceUnavailable && (
      <div ref={departureRef}>
        <div className="flex items-center justify-between mb-2">
          <h4 className="font-semibold text-gray-800 text-xs">{t('booking.availableDepartureTimes')}</h4>
          {hasAvailableSlots && <span className="text-[10px] text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">{t('booking.selectOneToContinue')}</span>}
        </div>

        {!hasAvailableSlots && !option.isStopSaleBlocked && (
          <div role="status" className="mb-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {t('booking.noDeparturesThisDate')}
          </div>
        )}

        {!hasAvailableSlots && option.isStopSaleBlocked && (
          <div className="mb-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <div className="font-semibold">{t('booking.unavailableOnDate')}</div>
            <div className="mt-0.5 text-amber-700">
              {option.stopSaleReason || t('booking.optionStopSaled')}
            </div>
          </div>
        )}

        {capacityBlocked && blockedMessage && (
          <div className="mb-2 rounded-xl border border-gray-200 bg-gray-100 px-3 py-2 text-xs text-gray-700">
            <div className="font-semibold">{t(...blockedMessage)}</div>
            <div className="mt-0.5 text-gray-500">
              {t('booking.adjustParticipants')}
            </div>
          </div>
        )}

        {/* More than one departure: a dropdown, so a long timetable does not
            push the other options off the screen. Price and remaining spots
            stay visible on every row, and a sold-out time is not selectable
            (client request 2026-08-21). */}
        {usesSlotDropdown && (
          <div className="relative">
            <button
              type="button"
              onClick={() => !capacityBlocked && setSlotMenuOpen(open => !open)}
              disabled={capacityBlocked}
              aria-expanded={slotMenuOpen}
              aria-haspopup="listbox"
              className={`w-full flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2 text-left transition-all ${
                capacityBlocked
                  ? 'border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed'
                  : selectedSlotForOption
                  ? 'border-red-500 bg-red-50 text-gray-900'
                  : 'border-gray-300 bg-white text-gray-800 hover:border-red-400'
              }`}
            >
              <span className="min-w-0">
                <span className="block text-sm font-bold leading-tight">
                  {selectedSlotForOption ? selectedSlotForOption.time : t('booking.selectTime')}
                </span>
                <span className="block text-[10px] text-gray-500">
                  {selectedSlotForOption
                    ? t('tour.spotsLeft', { count: selectedSlotForOption.available })
                    : t('booking.timesAvailable', { available: bookableSlotCount, total: option.timeSlots.length })}
                </span>
              </span>
              <span className="flex items-center gap-2 flex-shrink-0">
                {selectedSlotForOption && (
                  <span className="text-xs font-semibold text-gray-700">{formatPrice(selectedSlotForOption.price)}</span>
                )}
                <ChevronDown size={16} className={`text-gray-400 transition-transform ${slotMenuOpen ? 'rotate-180' : ''}`} />
              </span>
            </button>

            {slotMenuOpen && !capacityBlocked && (
              <div
                role="listbox"
                className="mt-2 max-h-64 overflow-y-auto rounded-xl border-2 border-gray-200 bg-white shadow-lg divide-y divide-gray-100"
              >
                {option.timeSlots.map(timeSlot => {
                  const isSelected = isSelectedTimeSlot(selectedTimeSlot, option.id, timeSlot.id);
                  const isSoldOut = timeSlot.available === 0;
                  const slotDiscount = percentageOff(timeSlot.originalPrice, timeSlot.price);
                  return (
                    <button
                      key={timeSlot.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={isSoldOut}
                      onClick={() => {
                        if (isSoldOut) return;
                        onSelect(timeSlot);
                        setSlotMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors ${
                        isSoldOut
                          ? 'bg-gray-50 text-gray-400 cursor-not-allowed'
                          : isSelected
                          ? 'bg-red-50 text-gray-900'
                          : 'text-gray-800 hover:bg-gray-50'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-bold leading-tight">{timeSlot.time}</span>
                        <span className={`block text-[10px] ${isSoldOut ? 'text-gray-400' : 'text-gray-500'}`}>
                          {isSoldOut ? t('tour.fullyBooked') : t('tour.spotsLeft', { count: timeSlot.available })}
                        </span>
                      </span>
                      <span className="flex items-center gap-2 flex-shrink-0">
                        {slotDiscount > 0 && !isSoldOut && (
                          <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                            {slotDiscount}% off
                          </span>
                        )}
                        <span className={`text-xs font-semibold ${isSoldOut ? 'text-gray-400' : 'text-gray-700'}`}>
                          {formatPrice(timeSlot.price)}
                        </span>
                        {isSelected && <Check size={12} className="text-red-600" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className={`grid grid-cols-1 gap-2 ${usesSlotDropdown ? 'hidden' : ''}`}>
          {option.timeSlots.map(timeSlot => {
            const isSelected = isSelectedTimeSlot(selectedTimeSlot, option.id, timeSlot.id);
            const isLowAvailability = timeSlot.available <= 3;
            const isSoldOut = timeSlot.available === 0;
            const slotDiscount = percentageOff(timeSlot.originalPrice, timeSlot.price);

            return (
              <motion.button
                key={timeSlot.id}
                onClick={() => !isSoldOut && !capacityBlocked && onSelect(timeSlot)}
                disabled={isSoldOut || capacityBlocked}
                whileHover={{ scale: isSoldOut || capacityBlocked ? 1 : 1.02 }}
                whileTap={{ scale: isSoldOut ? 1 : 0.98 }}
                className={`relative px-3 py-2 rounded-full text-sm font-medium transition-all border-2 ${
                  isSelected
                    ? 'bg-gradient-to-r from-red-600 to-orange-600 text-white border-red-600 shadow-md'
                    : isSoldOut || capacityBlocked
                    ? 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'
                    : 'bg-white border-gray-300 text-gray-800 hover:border-red-400 hover:shadow-sm hover:bg-red-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="text-left">
                    <div className="font-bold text-sm leading-tight">{timeSlot.time}</div>
                    <div className={`text-[10px] ${isSelected ? 'text-red-100' : 'text-gray-500'}`}>
                      {isSoldOut ? t('tour.fullyBooked') : t('tour.spotsLeft', { count: timeSlot.available })}
                    </div>
                  </div>

                  <div className="text-right">
                    {timeSlot.isPopular && !isSelected && (
                      <div className="bg-orange-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                        {t('booking.popular')}
                      </div>
                    )}
                    <div className="flex items-center justify-end gap-1.5">
                      {slotDiscount > 0 && (
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          isSelected ? 'bg-white/20 text-white' : 'bg-red-100 text-red-700'
                        }`}>
                          {slotDiscount}% off
                        </span>
                      )}
                      <div>
                        {slotDiscount > 0 && (
                          <div className={`text-[10px] line-through ${isSelected ? 'text-red-100' : 'text-gray-400'}`}>
                            {formatPrice(timeSlot.originalPrice!)}
                          </div>
                        )}
                        <div className={`text-xs font-semibold ${isSelected ? 'text-white' : 'text-gray-700'}`}>
                          {formatPrice(timeSlot.price)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {isLowAvailability && !isSoldOut && !isSelected && (
                  <div className="absolute -top-1.5 left-1/2 transform -translate-x-1/2">
                    <div className="bg-red-500 text-white text-[10px] px-2 py-0.5 rounded-full font-bold shadow">
                      {t('booking.almostFull')}
                    </div>
                  </div>
                )}

                {isSelected && (
                  <div className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-white/20 flex items-center justify-center">
                    <Check size={10} />
                  </div>
                )}
              </motion.button>
            );
          })}
        </div>
      </div>
      )}

      {/* Trust Indicators */}
      <div className="flex items-center gap-2.5 mt-2 pt-2 border-t border-gray-200">
        <div className="flex items-center gap-1 text-[10px] text-gray-600">
          <Shield size={10} className="text-green-500" />
          <span>{t('tour.tieredRefunds')}</span>
        </div>
        <div className="flex items-center gap-1 text-[10px] text-gray-600">
          <CheckCircle size={10} className="text-blue-500" />
          <span>{t('tour.instantConfirmation')}</span>
        </div>
        {provenRating && provenRating.rating >= 4.5 && (
          <div className="flex items-center gap-1 text-[10px] text-gray-600">
            <Heart size={10} className="text-red-500" />
            <span>{t('booking.highlyRated')}</span>
          </div>
        )}
      </div>
      </div>
    </motion.div>
  );
};

// Enhanced Add-on Card
const AddOnCard: React.FC<{
  addOn: AddOnTour;
  quantity: number;
  onQuantityChange: (id: string, quantity: number) => void;
  guestCount: number;
}> = ({ addOn, quantity, onQuantityChange, guestCount }) => {
  const t = useTranslations();
  const { formatPrice } = useSettings();
  const IconComponent = addOn.icon || Gift;
  const isSelected = quantity > 0;
  const addOnLabel = addOn.title || addOn.name || t('booking.tourEnhancements');

  // Per-person add-ons are chosen 1..N by the guest (N = paying participants)
  // instead of being multiplied by the party size automatically.
  const perPersonLimit = Math.max(1, guestCount);
  const calculatedQuantity = addOn.perGuest ? clampAddOnQuantity(quantity, perPersonLimit) : quantity;
  const lineTotal = isSelected ? addOn.price * calculatedQuantity : 0;
  const stepQuantity = (event: React.MouseEvent, delta: 1 | -1) => {
    event.stopPropagation();
    const next = calculatedQuantity + delta;
    if (next < 1 || next > perPersonLimit) return;
    onQuantityChange(addOn.id, next);
  };

  const getCategoryColor = (category: string) => {
    switch (category) {
      case 'Photography': return 'from-purple-400 to-pink-400';
      case 'Transport': return 'from-red-400 to-orange-400';
      case 'Experience': return 'from-green-400 to-emerald-400';
      case 'Food': return 'from-orange-400 to-red-400';
      default: return 'from-gray-400 to-gray-500';
    }
  };

  const handleToggle = () => {
    onQuantityChange(addOn.id, nextAddOnSelectionQuantity(quantity));
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      onClick={handleToggle}
      className={`relative border-2 rounded-2xl p-4 sm:p-5 transition-all cursor-pointer ${
        isSelected
          ? 'border-red-400 bg-red-50 shadow-lg scale-105'
          : 'border-gray-200 bg-white hover:border-gray-300 hover:shadow-md'
      }`}
    >
      {/* Category Badge */}
      <div className="absolute -top-2 left-4">
        <span className={`bg-gradient-to-r ${getCategoryColor(addOn.category || '')} text-white px-3 py-1 rounded-full text-xs font-semibold`}>
          {addOnCategoryLabel(addOn.category, t)}
        </span>
      </div>

      {/* Popular Badge */}
      {addOn.popular && (
        <div className="absolute -top-2 right-4">
          <span className="bg-gradient-to-r from-yellow-400 to-orange-400 text-white px-3 py-1 rounded-full text-xs font-semibold flex items-center gap-1">
            <Star size={10} fill="white" />
            {t('booking.popular')}
          </span>
        </div>
      )}

      <div className="flex items-start gap-3 sm:gap-4 mb-4 mt-2">
        {/* Icon */}
        <div className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-gradient-to-br ${getCategoryColor(addOn.category || '')} flex items-center justify-center text-white flex-shrink-0`}>
          <IconComponent size={20} />
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <h4 className="font-bold text-gray-800 text-sm sm:text-base mb-1">{addOnLabel}</h4>
          <p className="text-xs sm:text-sm text-gray-600 line-clamp-2 leading-relaxed mb-3">{addOn.description}</p>

          {/* Price Section */}
          <div className="flex items-center justify-between">
            <div>
              {addOn.originalPrice != null && addOn.originalPrice > addOn.price && (
                <span className="text-sm text-gray-400 line-through block">
                  {formatPrice(addOn.originalPrice)}
                </span>
              )}
              <div className="flex items-center gap-2">
                <span className="text-base sm:text-lg font-bold text-red-600">
                  {formatPrice(addOn.price)}
                </span>
                {Number(addOn.savings) > 0 && (
                  <span className="text-xs text-green-600 font-semibold bg-green-100 px-2 py-1 rounded-full">
                    {t('price.save')} {formatPrice(addOn.savings ?? 0)}
                  </span>
                )}
              </div>
              <div className="text-xs text-gray-500 mt-1">
                {addOn.perGuest ? t('booking.pricePerPerson') : t('booking.pricePerGroup')}
              </div>
              {addOn.perGuest && isSelected && (
                <div className="mt-2 flex items-center gap-2" data-testid={`addon-quantity-${addOn.id}`}>
                  <div className="inline-flex items-center rounded-full border border-red-200 bg-white" role="group" aria-label={t('booking.addOnQuantityLabel', { title: addOnLabel })}>
                    <button
                      type="button"
                      aria-label={t('booking.removeOneAddOn', { title: addOnLabel })}
                      disabled={calculatedQuantity <= 1}
                      onClick={(event) => stepQuantity(event, -1)}
                      className="h-8 w-8 rounded-full text-base font-bold text-red-600 disabled:opacity-40"
                    >
                      −
                    </button>
                    <span className="min-w-[1.5rem] text-center text-sm font-bold text-gray-900" aria-live="polite">{calculatedQuantity}</span>
                    <button
                      type="button"
                      aria-label={t('booking.addOneAddOn', { title: addOnLabel })}
                      disabled={calculatedQuantity >= perPersonLimit}
                      onClick={(event) => stepQuantity(event, 1)}
                      className="h-8 w-8 rounded-full text-base font-bold text-red-600 disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                  <span className="text-xs text-gray-500">
                    {calculatedQuantity >= perPersonLimit
                      ? t('booking.addOnMaxPerParticipant', { count: perPersonLimit })
                      : t('booking.addOnUpTo', { count: perPersonLimit })} · {formatPrice(lineTotal)}
                  </span>
                </div>
              )}
            </div>

            {/* Selection Indicator */}
            {isSelected ? (
              <motion.button
                type="button"
                aria-pressed="true"
                aria-label={t('booking.removeAddOn', { title: addOnLabel })}
                onClick={(event) => {
                  event.stopPropagation();
                  handleToggle();
                }}
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-red-500 text-white flex items-center justify-center"
              >
                <Check size={16} />
              </motion.button>
            ) : (
              <motion.button
                type="button"
                aria-pressed="false"
                aria-label={t('booking.selectAddOn', { title: addOnLabel })}
                onClick={(event) => {
                  event.stopPropagation();
                  handleToggle();
                }}
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                className="w-8 h-8 sm:w-10 sm:h-10 rounded-full border-2 border-gray-300 text-gray-500 flex items-center justify-center"
              >
                <Plus size={16} />
              </motion.button>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
};

const BookingSummaryCard: React.FC<{
  bookingData: BookingData;
  tour: Tour | null;
  availability: AvailabilityData | null;
  onEditClick: (section: 'date' | 'guests') => void;
}> = ({ bookingData, tour, availability, onEditClick }) => {
  const t = useTranslations();
  const locale = useLocale();
  const formatDate = (date: Date) => {
    // Western digits in every language, Arabic included, like the rest of the site.
    return date.toLocaleDateString(`${locale}-u-nu-latn`, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric'
    });
  };

  const formatParticipants = () => {
    const total = bookingData.adults + bookingData.children + bookingData.infants;
    const parts = [];
    if (bookingData.adults > 0) parts.push(`${bookingData.adults} ${bookingData.adults > 1 ? t('booking.adults') : t('booking.adult')}`);
    if (bookingData.children > 0) parts.push(`${bookingData.children} ${bookingData.children > 1 ? t('booking.children') : t('booking.child')}`);
    if (bookingData.infants > 0) parts.push(`${bookingData.infants} ${bookingData.infants > 1 ? t('booking.infants') : t('booking.infant')}`);
    return `${total} ${total > 1 ? t('booking.participants') : t('booking.participant')} (${parts.join(', ')})`;
  };

  const guideLanguages = findSelectedBookingOption(availability?.tourOptions, bookingData.selectedTimeSlot)?.languages
    || tour?.languages
    || [];

  // Get tour display data with proper fallbacks
  const tourDisplayData = tour ? {
    id: tour.id || tour._id,
    title: tour.title,
    image: tour.image,
    duration: tour.duration,
    ratingLabel: ratingLabel(tour.rating, tour.reviews),
    destination: typeof tour.destination === 'string' 
      ? tour.destination 
      : tour.destination?.name || 'Unknown',
  } : null;

  return (
    <div className="bg-gradient-to-br from-slate-50 to-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-lg">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg sm:text-xl font-bold text-slate-900">{t('booking.bookingSummary')}</h3>
        <div className="bg-red-100 text-red-700 px-3 py-1 rounded-full text-xs font-semibold">
          {t('booking.finalReview')}
        </div>
      </div>

      <div className="space-y-4">
        {/* Date & Time */}
        <motion.div 
          className="flex items-start justify-between p-4 bg-white rounded-2xl border border-slate-200 hover:shadow-md transition-all group"
          whileHover={{ scale: 1.01 }}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center">
              <Calendar size={20} className="text-blue-600" />
            </div>
            <div>
              <div className="font-semibold text-slate-800 text-sm sm:text-base">
                {bookingData.selectedDate ? formatDate(bookingData.selectedDate) : t('booking.noDateSelected')}
              </div>
              <div className="text-xs sm:text-sm text-slate-500">
                {bookingData.selectedTimeSlot ? t('booking.atTime', { time: bookingData.selectedTimeSlot.time }) : t('booking.noTimeSelected')}
              </div>
            </div>
          </div>
          <motion.button
            type="button"
            aria-label={t('booking.changeDate')}
            onClick={() => onEditClick('date')}
            className="flex h-11 w-11 shrink-0 items-center justify-center text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-full transition-all sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.95 }}
          >
            <Edit size={16} />
          </motion.button>
        </motion.div>

        {/* Participants */}
        <motion.div 
          className="flex items-start justify-between p-4 bg-white rounded-2xl border border-slate-200 hover:shadow-md transition-all group"
          whileHover={{ scale: 1.01 }}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-purple-100 rounded-full flex items-center justify-center">
              <Users size={20} className="text-purple-600" />
            </div>
            <div>
              <div className="font-semibold text-slate-800 text-sm sm:text-base">
                {formatParticipants()}
              </div>
              <div className="text-xs sm:text-sm text-slate-500">
                {t('tour.groupSize')}
              </div>
            </div>
          </div>
          <motion.button
            type="button"
            aria-label={t('booking.changeGuests')}
            onClick={() => onEditClick('guests')}
            className="flex h-11 w-11 shrink-0 items-center justify-center text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-full transition-all sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.95 }}
          >
            <Edit size={16} />
          </motion.button>
        </motion.div>

        {/* Languages the chosen option is really guided in. There is nothing to pick, so no edit button. */}
        {guideLanguages.length > 0 && (
          <div className="flex items-start justify-between p-4 bg-white rounded-2xl border border-slate-200">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-green-100 rounded-full flex items-center justify-center">
                <Languages size={20} className="text-green-600" />
              </div>
              <div>
                <div className="font-semibold text-slate-800 text-sm sm:text-base">
                  {formatLanguageList(guideLanguages, locale)}
                </div>
                <div className="text-xs sm:text-sm text-slate-500">
                  {t('tour.languages')}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Selected Tour Option */}
        {(() => {
          const selectedOption = findSelectedBookingOption(
            availability?.tourOptions,
            bookingData.selectedTimeSlot,
          );
          
          if (selectedOption) {
            return (
              <motion.div 
                className="flex items-start justify-between p-4 bg-white rounded-2xl border border-slate-200 hover:shadow-md transition-all group"
                whileHover={{ scale: 1.01 }}
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-orange-100 rounded-full flex items-center justify-center">
                    <Star size={20} className="text-orange-600" />
                  </div>
                  <div>
                    <div className="font-semibold text-slate-800 text-sm sm:text-base">
                      {selectedOption.title}
                    </div>
                    <div className="text-xs sm:text-sm text-slate-500 flex items-center gap-2">
                      <span>{formatDuration(selectedOption.duration, locale)}</span>
                      {selectedOption.languages.length > 0 && (
                        <>
                          <span>•</span>
                          <span>{formatLanguageList(selectedOption.languages.slice(0, 2), locale)}</span>
                        </>
                      )}
                      {selectedOption.badge && (
                        <>
                          <span>•</span>
                          <span className="text-orange-600 font-medium">{selectedOption.badge}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <motion.button
                  type="button"
            aria-label={t('booking.changeDate')}
            onClick={() => onEditClick('date')}
                  className="flex h-11 w-11 shrink-0 items-center justify-center text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-full transition-all sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.95 }}
                >
                  <Edit size={16} />
                </motion.button>
              </motion.div>
            );
          }
          return null;
        })()}

        {/* Tour Information */}
        {tourDisplayData && (
          <div className="flex items-start gap-3 p-4 bg-gradient-to-r from-red-50 to-orange-50 rounded-2xl border border-red-200">
            <div className="w-12 h-12 rounded-full overflow-hidden flex-shrink-0">
              <Image 
                src={tourDisplayData.image} 
                alt={tourDisplayData.title} 
                width={48} 
                height={48} 
                className="w-full h-full object-cover" 
              />
            </div>
            <div className="flex-1">
              <div className="font-bold text-slate-800 text-sm sm:text-base line-clamp-2">
                {tourDisplayData.title}
              </div>
              <div className="text-xs sm:text-sm text-slate-600 mt-1">
                {formatDuration(tourDisplayData.duration, locale)}
                {tourDisplayData.ratingLabel ? ` • ${tourDisplayData.ratingLabel} ⭐` : ''}
              </div>
              {tourDisplayData.destination && (
                <div className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                  <MapPin size={12} />
                  {tourDisplayData.destination}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// Main Enhanced Booking Sidebar Component
interface BookingSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  tour: Tour;
  // Optional server-prefetched stop-sale state. When provided, the calendar
  // renders with correct state on first paint and skips the client-side
  // loading flash. A background refresh still runs on mount to pick up
  // changes that happened after the page was cached.
  initialStopSaleDates?: Record<string, StopSaleDayInfo>;
}

const BookingSidebar: React.FC<BookingSidebarProps> = ({ isOpen, onClose, tour, initialStopSaleDates }) => {
  const t = useTranslations();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalBehavior(dialogRef, isOpen, onClose);
  const router = useRouter();
  const { formatPrice } = useSettings();
  // Headline per-person price: what one guest can actually book (same as the trip page and cards).
  const headlinePricing = useMemo(() => bookableTripPrice(tour as Parameters<typeof bookableTripPrice>[0]), [tour]);
  const headlineUnit = useMemo(() => customerPriceUnit(tour as Parameters<typeof customerPriceUnit>[0]), [tour]);
  const { addToCart } = useCart();
  const locale = useLocale();
  const rtl = isRTL(locale);
  const BackIcon = rtl ? ArrowRight : ArrowLeft;
  const ContinueIcon = rtl ? ArrowLeft : ArrowRight;
  const [currentStep, setCurrentStep] = useState(1);
  const [isProcessing, setIsProcessing] = useState<false | 'cart' | 'checkout'>(false);
  
  const datePickerRef = useRef<HTMLDivElement>(null);
  const participantsRef = useRef<HTMLDivElement>(null);
  const scrollableContentRef = useRef<HTMLDivElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const lastToastTimeSlotRef = useRef<string | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [showParticipantsDropdown, setShowParticipantsDropdown] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [availability, setAvailability] = useState<AvailabilityData | null>(null);
  // Read inside state-updater callbacks (they must not close over stale state).
  const availabilityRef = useRef<AvailabilityData | null>(null);
  useEffect(() => { availabilityRef.current = availability; }, [availability]);
  const [animationKey, setAnimationKey] = useState(0);

  const [bookingData, setBookingData] = useState<BookingData>({
    selectedDate: null,
    selectedTimeSlot: null,
    adults: 1,
    children: 0,
    infants: 0,
    selectedAddOns: {},
    selectedLanguage: 'English',
    specialRequests: '',
  });

  // Stop-sale state (Bug #1 parity with tourticket-destinations).
  // Keyed by YYYY-MM-DD. A date is present if the admin has fully or
  // partially blocked it via the stop-sale admin flow. The calendar memo
  // below overlays this on top of tour.availability so blocked dates render
  // as unclickable — before this, a user could pick a blocked date and only
  // discover the block on the next step.
  const [stopSaleDates, setStopSaleDates] = useState<Record<string, StopSaleDayInfo>>(
    () => initialStopSaleDates || {},
  );
  // Flipped true after the first stop-sale fetch completes (success or
  // failure). The calendar suppresses availability dots + date clicks until
  // this is true so stop-saled dates can't briefly render as "available".
  // If we got server-prefetched data we're already "loaded" on first paint.
  const [stopSaleLoadFailed, setStopSaleLoadFailed] = useState(false);
  const [hasLoadedStopSales, setHasLoadedStopSales] = useState(false);
  const [monthAvailability, setMonthAvailability] = useState<Record<string, 'high' | 'full'>>({});

  const [calendarMonth, setCalendarMonth] = useState(egyptCalendarDate);
  const availabilityRequest = useRef(0);
  const availabilityReads = useRef(new Map<string, Promise<{ data?: { days?: Record<string, StopSaleDayInfo> }; availableSlotsByDate?: Record<string, unknown[]>; fullyBookedDates?: string[] } | null>>());
  const readAvailability = useCallback((url: string): Promise<{ data?: { days?: Record<string, StopSaleDayInfo> }; availableSlotsByDate?: Record<string, unknown[]>; fullyBookedDates?: string[] } | null> => {
    const pending = availabilityReads.current.get(url);
    if (pending) return pending;
    const request = fetch(url, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null).finally(() => availabilityReads.current.delete(url));
    availabilityReads.current.set(url, request);
    return request;
  }, []);
  const stopSaleTourId = tour?.id || tour?._id;
  const fetchStopSaleDates = useCallback(async (monthsOverride?: Array<{ month: number; year: number }>) => {
    const requestId = ++availabilityRequest.current;
    setHasLoadedStopSales(false);
    const tourId = stopSaleTourId;
    if (!tourId) return { days: {} as Record<string, StopSaleDayInfo>, failed: true, requestId };

    try {
      const monthsToFetch = monthsOverride && monthsOverride.length > 0
        ? monthsOverride
        : [{ month: calendarMonth.getMonth() + 1, year: calendarMonth.getFullYear() }];

      const responses = await Promise.all(
        monthsToFetch.map(({ month, year }) =>
          Promise.all([
            readAvailability(`/api/tours/${tourId}/stop-sales?month=${month}&year=${year}`),
            readAvailability(`/api/tours/${tourId}/availability?month=${year}-${String(month).padStart(2, '0')}`),
          ]).then(([stops, capacity]) => stops && capacity && capacity.availableSlotsByDate && Array.isArray(capacity.fullyBookedDates) ? { ...stops, capacity } : null).catch(() => null),
        ),
      );

      // A month we could not load is NOT a month with no stop-sales. Reporting
      // it as available is how blocked dates were offered for booking.
      const failed = responses.some((res) => res === null);
      const monthMap: Record<string, 'high' | 'full'> = {};
      for (const response of responses) {
        if (!response) continue;
        for (const date of (response.capacity.fullyBookedDates || [])) monthMap[date] = 'full';
        for (const [date, slots] of Object.entries(response.capacity.availableSlotsByDate || {})) {
          monthMap[date] = Array.isArray(slots) && slots.length > 0 ? 'high' : 'full';
        }
      }
      if (requestId === availabilityRequest.current) {
        setMonthAvailability(monthMap);
        if (!failed) {
          setBookingData(previous => previous.selectedDate && monthMap[toDateOnlyString(previous.selectedDate)] === 'full'
            ? { ...previous, selectedDate: null, selectedTimeSlot: null }
            : previous);
        }
      }
      const next: Record<string, StopSaleDayInfo> = {};
      for (const res of responses) {
        const days = res?.data?.days as Record<string, StopSaleDayInfo> | undefined;
        if (!days) continue;
        for (const [key, value] of Object.entries(days)) {
          if (value?.status === 'full' || value?.status === 'partial') {
            if (next[key]?.status !== 'full') {
              next[key] = {
                status: value.status,
                stoppedOptionIds: Array.isArray(value.stoppedOptionIds) ? value.stoppedOptionIds : [],
                reasons: value.reasons || {},
              };
            }
          }
        }
      }

      return { days: next, failed, requestId };
    } catch (err) {
      // The server still blocks the booking, but letting the calendar look
      // fully open sends the guest through four steps to a hard rejection.
      console.warn('[BookingSidebar] stop-sale month fetch failed:', err);
      return { days: {} as Record<string, StopSaleDayInfo>, failed: true, requestId };
    }
  }, [stopSaleTourId, calendarMonth, readAvailability]);

  useEffect(() => {
    if (!isOpen || !showDatePicker) return;
    let cancelled = false;

    (async () => {
      const { days, failed, requestId } = await fetchStopSaleDates();
      if (cancelled || requestId !== availabilityRequest.current) return;
      if (Object.keys(days).length > 0) {
        setStopSaleDates((prev) => ({ ...prev, ...days }));
      }
      setStopSaleLoadFailed(failed);
      setHasLoadedStopSales(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [fetchStopSaleDates, isOpen, showDatePicker]);

  const retryStopSales = useCallback(() => {
    setHasLoadedStopSales(false);
    void fetchStopSaleDates().then(({ days, failed, requestId }) => {
      if (requestId !== availabilityRequest.current) return;
      if (Object.keys(days).length > 0) {
        setStopSaleDates((prev) => ({ ...prev, ...days }));
      }
      setStopSaleLoadFailed(failed);
      setHasLoadedStopSales(true);
    });
  }, [fetchStopSaleDates]);

  // Generate calendar availability based on tour's availability settings
  const calendarAvailability = useMemo(() => {
    const availabilityMap: Record<string, 'high' | 'medium' | 'low' | 'full'> = { ...monthAvailability };

    // Overlay stop-sale state: fully blocked days become 'full' (unclickable),
    // partially blocked days downgrade to 'low' as a visual warning while
    // remaining selectable so partially-available options can still be picked.
    for (const [key, info] of Object.entries(stopSaleDates)) {
      if (info.status === 'full') {
        availabilityMap[key] = 'full';
      } else if (info.status === 'partial' && availabilityMap[key] !== 'full') {
        availabilityMap[key] = 'low';
      }
    }

    return availabilityMap;
  }, [monthAvailability, stopSaleDates]);


  // Get tour display data with proper fallbacks
  const tourDisplayData = useMemo(() => {
    if (!tour) return null;
    
    return {
      id: tour.id || tour._id,
      title: tour.title,
      image: tour.image,
      duration: tour.duration,
      ratingLabel: ratingLabel(tour.rating, tour.reviews),
      destination: typeof tour.destination === 'string' 
        ? tour.destination 
        : tour.destination?.name || 'Unknown',
      discountPrice: tour.discountPrice,
      discountPercent: tour.discountPercent,
      originalPrice: tour.originalPrice,
      maxGroupSize: tour.maxGroupSize || 15,
      highlights: tour.highlights || [],
      includes: tour.includes || [],
      whatsIncluded: tour.whatsIncluded || [],
      bookingOptions: tour.bookingOptions || [],
      tags: tour.tags || [],
      cancellationPolicy: CANCELLATION_POLICY_SUMMARY,
      operatedBy: tour.operatedBy || 'Tour Operator',
      meetingPoint: tour.meetingPoint,
      languages: tour.languages || ['English'],
    };
  }, [tour]);

  // Helper function to generate time slots from tour availability settings.
  // `honorSlotPrice` applies a universal slot's own price — only the standard
  // no-option path may do that, because checkout only honours universal slot
  // prices when no booking option is selected (an option without configured
  // slots is always charged at its own price).
  const generateTimeSlotsFromAvailability = useCallback((price: number, optionIndex: number, honorSlotPrice = false): TimeSlot[] => {
    // Use actual slots from tour.availability if available
    if (tour?.availability?.slots && tour.availability.slots.length > 0) {
      return tour.availability.slots.map((slot, slotIndex) => {
        const slotPricing = honorSlotPrice ? effectiveTourPrice(tour, slot) : null;
        const adult = slotPricing?.price ?? price;
        return {
          id: `slot-${optionIndex}-${slotIndex}`,
          time: slot.time,
          available: slot.capacity,
          price: adult,
          guestPrices: honorSlotPrice
            ? effectiveSlotGuestPrices({
                adult,
                base: tour.revenueGuestPrices,
                slot,
                discountPercent: tour.discountPercent,
                applyDiscount: true,
              })
            : undefined,
          originalPrice: slotPricing?.discountApplied ? slotPricing.originalPrice : undefined,
          isPopular: slotIndex === 0, // Mark first slot as popular
          originalAvailable: slot.capacity,
        };
      });
    }

    // Fallback to default slots if none configured in admin
    return [
      { id: `slot-${optionIndex}-1`, time: '09:00', available: 15, price: price, isPopular: false },
      { id: `slot-${optionIndex}-2`, time: '14:00', available: 15, price: price, isPopular: true },
    ];
  }, [tour]);

  // OPTIMIZED: Use pre-fetched data from tour prop (SSR/ISR) instead of client-side API calls
  const fetchAvailability = useCallback(async (date: Date) => {
    setIsLoading(true);
    setError('');

    try {
      const tourId = tour._id || tour.id;
      if (!tourId) {
        throw new Error("Tour ID is missing");
      }

      const selectedDateKey = toDateOnlyString(date);
      const selectedStopSale = stopSaleDates[selectedDateKey];

      if (selectedStopSale?.status === 'full') {
        throw new CustomerNotice(t('booking.dateClosed'));
      }

      // Pricing keys can change while this ISR page is still cached. Always
      // reconcile with the live options endpoint before showing bookable
      // choices so a stale page can never submit an obsolete pricing key.
      const bookingOptions = await loadCurrentBookingOptions<BookingOption>(
        tourId,
        tour.bookingOptions || [],
        fetch,
        locale,
      );

      let tourOptions: TourOption[];
      if (bookingOptions.length > 0) {
        tourOptions = bookingOptions.map((option, index) => {
          // Same helper the server charges with, so the quoted price and the
          // charged price cannot drift apart. Options from the live endpoint
          // arrive already priced (they carry no opt-in flag), so this is a
          // passthrough for them and only reprices the embedded fallback.
          const pricing = effectiveOptionPrice(tourDisplayData, option);
          // Checkout refuses an option without a stored price, so it is
          // quoted as unpriced (never the tour base or an invented figure).
          const optionPrice = typeof option.price === 'number' ? pricing.price : 0;
          const optionId = option.id || option._id || `option-${index}`;
          const isStopSaleBlocked = selectedStopSale?.status === 'partial' && selectedStopSale.stoppedOptionIds.includes(optionId);
          const stopSaleReason = selectedStopSale?.reasons?.[optionId] || selectedStopSale?.reasons?.all;
          const baseTimeSlots: TimeSlot[] = Array.isArray(option.timeSlots) && option.timeSlots.length > 0
            ? option.timeSlots.map((slot, slotIndex) => {
                const slotPricing = effectiveOptionPrice(tourDisplayData, option, slot);
                return {
                  id: slot.id || `slot-${index}-${slotIndex}`,
                  time: slot.time,
                  available: slot.available ?? slot.capacity ?? 15,
                  originalAvailable: slot.available ?? slot.capacity ?? 15,
                  price: slotPricing.price,
                  guestPrices: slot.guestPrices,
                  originalPrice: slotPricing.discountApplied ? slotPricing.originalPrice : slot.originalPrice,
                  isPopular: slot.isPopular ?? slotIndex === 0,
                };
              })
            : generateTimeSlotsFromAvailability(optionPrice, index);
          // A departure without a real price (a 0 base that no start-time
          // price overrides) is not offered: checkout would refuse it, and
          // showing it quoted the option at $0.00.
          const pricedTimeSlots = baseTimeSlots.filter((slot) => isRealPrice(slot.price));
          return {
            id: optionId,
            pricingKey: option.pricingKey,
            type: option.type,
            minCapacity: option.minCapacity ?? null,
            maxCapacity: option.maxCapacity ?? null,
            title: option.label || option.title || 'Tour Option',
            price: optionPrice,
            guestPrices: option.guestPrices,
            originalPrice: pricing.discountApplied
              ? pricing.originalPrice
              : (option.originalPrice || optionPrice),
            // Shown only when the operator actually entered one (client
            // request 2026-08-21); never an invented "3 hours".
            duration: option.duration || tourDisplayData?.duration || '',
            languages: option.languages || tourDisplayData?.languages || ['English'],
            description: option.description || '',
            timeSlots: bindTimeSlotsToOption(optionId, futureDepartureSlots(selectedDateKey, pricedTimeSlots, new Date(), tour.bookingCutoffMinutes)).map((slot: TimeSlot) => ({
              ...slot,
              available: isStopSaleBlocked ? 0 : slot.available,
            })),
            priceUnavailable: pricedTimeSlots.length === 0,
            highlights: option.highlights || tourDisplayData?.highlights?.slice(0, 3) || [],
            included: option.included || tourDisplayData?.includes?.slice(0, 3) || [],
            groupSize: option.groupSize || '',
            difficulty: option.difficulty || undefined,
            badge: option.badge || undefined,
            discount: option.discount || percentageOff(
              pricing.discountApplied ? pricing.originalPrice : option.originalPrice,
              optionPrice,
            ) || undefined,
            isRecommended: option.isRecommended ?? index === 0,
            isStopSaleBlocked,
            stopSaleReason,
          };
        });
        // Bookable options first; an unpriced one stays visible, below them.
        tourOptions = [
          ...tourOptions.filter((option) => !option.priceUnavailable),
          ...tourOptions.filter((option) => option.priceUnavailable),
        ];
      } else {
        // Fallback to default tour options using actual availability slots.
        // The standard no-option path is the one place checkout honours a
        // universal slot price, so quote it here too.
        const standardPricing = effectiveTourPrice(tourDisplayData);
        const standardPrice = standardPricing.price;
        const baseTimeSlots = generateTimeSlotsFromAvailability(standardPrice, 0, true)
          .filter((slot) => isRealPrice(slot.price));
        const fallbackOptionId = 'standard-default';
        const isStopSaleBlocked = selectedStopSale?.status === 'partial' && selectedStopSale.stoppedOptionIds.includes(fallbackOptionId);
        tourOptions = [
          {
            id: fallbackOptionId,
            pricingKey: 'standard',
            type: 'Per Person',
            minCapacity: null,
            maxCapacity: null,
            title: 'Standard Tour Experience',
            price: standardPrice,
            originalPrice: standardPricing.discountApplied
              ? standardPricing.originalPrice
              : (tourDisplayData?.originalPrice || standardPrice),
            duration: tourDisplayData?.duration || '',
            languages: tourDisplayData?.languages || ['English'],
            description: '',
            timeSlots: bindTimeSlotsToOption(fallbackOptionId, futureDepartureSlots(selectedDateKey, baseTimeSlots, new Date(), tour.bookingCutoffMinutes)).map((slot) => ({
              ...slot,
              available: isStopSaleBlocked ? 0 : slot.available,
            })),
            priceUnavailable: baseTimeSlots.length === 0,
            highlights: tourDisplayData?.highlights?.slice(0, 3) || [],
            included: tourDisplayData?.includes?.slice(0, 3) || [],
            groupSize: `Max ${tourDisplayData?.maxGroupSize || 15} people`,
            difficulty: undefined,
            badge: undefined,
            discount: percentageOff(standardPricing.originalPrice, standardPricing.price) || undefined,
            isRecommended: true,
            isStopSaleBlocked,
            stopSaleReason: selectedStopSale?.reasons?.[fallbackOptionId] || selectedStopSale?.reasons?.all,
          }
        ];
      }

      // Use pre-fetched addOns from tour prop (SSR) if available
      let addOnsToUse: AddOnTour[];
      if (tour.addOns && tour.addOns.length > 0) {
        // Transform pre-fetched addOns to the expected format
        addOnsToUse = tour.addOns.map((addon, index) => ({
          id: addon.id || addon._id || `addon-${index}`,
          title: addon.name || addon.title || t('booking.extraFallbackTitle'),
          // Only the extra's own description; no filler text.
          description: addon.description || '',
          // Checkout charges the catalogue price (0 included), so show exactly that.
          price: Number.isFinite(Number(addon.price)) ? Number(addon.price) : 0,
          originalPrice: addon.originalPrice,
          required: addon.required || false,
          maxQuantity: addon.maxQuantity || 1,
          // Only extras the business marked as popular carry the badge.
          popular: addon.popular === true,
          category: (addon.category || 'Experience') as 'Transport' | 'Photography' | 'Food' | 'Experience',
          icon: getAddOnIcon(addon.category || 'Experience'),
          savings: addon.savings,
          perGuest: isPerPersonAddOn(addon),
          groupKey: addon.groupKey,
          groupTitle: addon.groupTitle,
          bookingOptionKeys: normalizedBookingOptionKeys(addon),
        }));
      } else {
        addOnsToUse = [];
      }

      const newAvailabilityData: AvailabilityData = {
        date: toDateOnlyString(date),
        timeSlots: [],
        addOns: addOnsToUse,
        tourOptions: tourOptions,
        specialOffers: []
      };

      setAvailability(newAvailabilityData);
      setCurrentStep(2);
      setAnimationKey(prev => prev + 1);
    } catch (err) {
      const errorMessage = err instanceof CustomerNotice ? err.message : t('booking.availabilityCheckFailed');
      setError(errorMessage);
      toast.error(errorMessage);
    } finally {
      setIsLoading(false);
    }
  }, [generateTimeSlotsFromAvailability, stopSaleDates, tour, tourDisplayData, t, locale]);

  // Enhanced price calculations with savings
  const { subtotal, addOnsTotal, total, totalSavings, tourPriceLabel, totalIsFrom } = useMemo(() => {
    let basePrice = 0;
    let originalBasePrice = 0;
    // Per-person add-ons: the guest's chosen units, capped at one per paying
    // participant (infants excluded) — the same rule checkout bills.
    const perPersonLimit = perPersonAddOnLimit(bookingData.adults, bookingData.children);

    let unitSizeForTotals: number | null = null;
    let unitTypeForTotals: string | null = null;
    let optionIsUnitPriced = false;
    // Before a pick: whether the estimate is the lowest of several prices of
    // its option, and the guest prices its card uses.
    let estimateIsFrom = false;
    let estimateFigures: ReturnType<typeof optionCardFigures> | null = null;
    if (bookingData.selectedTimeSlot) {
      basePrice = bookingData.selectedTimeSlot.price;

      const selectedOption = findSelectedBookingOption(
        availability?.tourOptions,
        bookingData.selectedTimeSlot,
      );
      if (selectedOption && isUnitPricedType(selectedOption.type)) {
        optionIsUnitPriced = true;
        unitSizeForTotals = effectiveUnitSize(selectedOption);
        unitTypeForTotals = selectedOption.type ?? null;
      }

      originalBasePrice = bookingData.selectedTimeSlot.originalPrice ||
                         selectedOption?.originalPrice ||
                         bookingData.selectedTimeSlot.price;
    } else if (tourDisplayData) {
      // Until the options are known, the heading price: the stored base price is
      // a figure no option may sell at. A whole-group price is not a price per
      // guest, so there the footer asks for an option instead.
      const start = headlineUnit === 'person' ? headlinePricing : null;
      basePrice = start?.price ?? 0;
      originalBasePrice = start?.originalPrice ?? 0;
      // Before a departure is chosen the running total is an estimate. Basing
      // it on the tour's per-guest price contradicts the option cards when the
      // options are whole-unit priced — the footer read a per-head total beside
      // a whole-unit card. Estimate from the cheapest option the party can
      // actually take, through the same rule the cards use.
      const party = bookingData.adults + bookingData.children + bookingData.infants;
      const tourOptionsForEstimate = availability?.tourOptions ?? [];
      const estimate = (availability?.tourOptions ?? [])
        .filter((candidate) => capacityAvailability(candidate, party).available)
        // Only an option with a real price can be an estimate (see
        // optionEstimatePrice); options that already carry one are unchanged.
        .flatMap((candidate) => {
          const quoted = optionEstimatePrice(candidate);
          if (quoted === null) return [];
          // The start time and the figures the card of the option shows for this
          // party (optionCardFigures), so the footer and the card agree.
          const quote = optionQuote(candidate, null);
          const figures = optionCardFigures(candidate, quote, bookingData.adults, bookingData.children, bookingData.infants);
          const unitPriced = isUnitPricedType(candidate.type);
          const units = unitPriced ? unitCount(party, effectiveUnitSize(candidate)) : null;
          const price = units !== null ? units * quoted : figures.subtotal;
          return [{ candidate, quoted, price, unitPriced, isFrom: quote.isFrom, figures }];
        })
        .sort((a, b) => a.price - b.price)[0];
      if (!estimate && tourOptionsForEstimate.length > 0) {
        // No option is priced, or none takes a party of this size: no figure to
        // estimate, so the footer asks for an option (a trip whose cheapest
        // option costs $66.28 read $139.00 here for one guest).
        basePrice = 0;
        originalBasePrice = 0;
      }
      if (estimate) {
        estimateIsFrom = estimate.isFrom;
        estimateFigures = estimate.figures;
        basePrice = estimate.quoted;
        originalBasePrice = estimate.quoted;
        if (estimate.unitPriced) {
          optionIsUnitPriced = true;
          unitSizeForTotals = effectiveUnitSize(estimate.candidate);
          unitTypeForTotals = estimate.candidate.type ?? null;
        }
      }
    }

    const childPrice = bookingData.selectedTimeSlot?.guestPrices?.child ?? basePrice * 0.5;
    const infantPrice = bookingData.selectedTimeSlot?.guestPrices?.infant ?? 0;
    // Unit-priced options (per couple/family/group) charge whole units over
    // the total participant count, rounded up — mirror of checkoutTourSubtotal.
    const totalParticipants = bookingData.adults + bookingData.children + bookingData.infants;
    const chargedUnits = optionIsUnitPriced
      ? unitCount(totalParticipants, unitSizeForTotals)
      : null;
    // Before a pick the footer prints exactly what the card of the estimated option
    // card prints (same start time, guest prices and compare-at price).
    const subtotalCalc = estimateFigures
      ? estimateFigures.subtotal
      : chargedUnits !== null
      ? chargedUnits * basePrice
      : (bookingData.adults * basePrice)
        + (bookingData.children * childPrice)
        + (bookingData.infants * infantPrice);
    const originalSubtotal = estimateFigures
      ? estimateFigures.originalSubtotal
      : chargedUnits !== null
      ? chargedUnits * originalBasePrice
      : (bookingData.adults * originalBasePrice) + (bookingData.children * originalBasePrice * 0.5);

    const addOnsCalc = Object.entries(bookingData.selectedAddOns).reduce((acc, [addOnId, quantity]) => {
      const addOn = availability?.addOns.find(a => a.id === addOnId);
      if (addOn) {
        const itemQuantity = addOn.perGuest ? clampAddOnQuantity(quantity, perPersonLimit) : quantity;
        return acc + (addOn.price * itemQuantity);
      }
      return acc;
    }, 0);

    const addOnsSavings = Object.entries(bookingData.selectedAddOns).reduce((acc, [addOnId, quantity]) => {
      const addOn = availability?.addOns.find(a => a.id === addOnId);
      if (addOn && addOn.savings) {
        const itemQuantity = addOn.perGuest ? clampAddOnQuantity(quantity, perPersonLimit) : quantity;
        return acc + (addOn.savings * itemQuantity);
      }
      return acc;
    }, 0);

    const tourSavings = originalSubtotal - subtotalCalc;
    const totalSavingsCalc = tourSavings + addOnsSavings;

    return {
      subtotal: subtotalCalc,
      addOnsTotal: addOnsCalc,
      total: subtotalCalc + addOnsCalc,
      totalSavings: totalSavingsCalc,
      // A unit-priced option is not a per-head charge, so the breakdown must
      // not word it as one: "5 Adults — $650" reads as $130 each.
      // Before a pick, the estimate is the lowest of several prices of its
      // option: the footer reads "From". A picked start time is exact.
      totalIsFrom: !bookingData.selectedTimeSlot && estimateIsFrom,
      tourPriceLabel: chargedUnits !== null
        ? t(...unitCountMessage(unitTypeForTotals, chargedUnits))
        : partyWords(bookingData.adults, bookingData.children, bookingData.infants, t, locale),
    };
  }, [bookingData, availability, tourDisplayData, headlinePricing, headlineUnit, t, locale]);

  const selectedBookingOption = useMemo(() => findSelectedBookingOption(
    availability?.tourOptions,
    bookingData.selectedTimeSlot,
  ), [availability?.tourOptions, bookingData.selectedTimeSlot]);

  // With several options the list is a stack of collapsed cards; one expands
  // at a time (client request 2026-08-21). A single option is never collapsed
  // — there is nothing to compare it against.
  const [expandedOptionId, setExpandedOptionId] = useState<string | null>(null);
  const toggleOptionExpanded = useCallback((optionId: string) => {
    setExpandedOptionId(prev => (prev === optionId ? null : optionId));
  }, []);
  // The card holding the current selection stays open even after a collapse,
  // so the chosen departure never hides behind a closed card.
  const effectiveExpandedOptionId = expandedOptionId
    ?? (bookingData.selectedTimeSlot?.optionId || null);

  const availableAddOns = useMemo(() => {
    const optionKey = selectedBookingOption?.pricingKey || (selectedBookingOption?.id === 'standard-default' ? 'standard' : null);
    return (availability?.addOns || []).filter((addOn) => isAddOnAvailableForOption(addOn, optionKey));
  }, [availability?.addOns, selectedBookingOption]);

  const availableAddOnGroups = useMemo(
    () => groupAvailableAddOns(availableAddOns),
    [availableAddOns],
  );

  // Reset when sidebar opens
  useEffect(() => {
    if (isOpen) {
      const timeoutId = window.setTimeout(() => {
        setCurrentStep(1);
        setIsProcessing(false);
        setIsLoading(false);
        setError('');
        setShowParticipantsDropdown(false);
        setShowDatePicker(false);
        setAvailability(null);
        setAnimationKey(0);
        setBookingData({
          selectedDate: null,
          selectedTimeSlot: null,
          adults: 1,
          children: 0,
          infants: 0,
          selectedAddOns: {},
          selectedLanguage: 'English',
          specialRequests: '',
        });
        lastToastTimeSlotRef.current = null;
      }, 0);
      return () => window.clearTimeout(timeoutId);
    }
  }, [isOpen]);

  // Scroll to top of booking content
  const scrollToTop = useCallback(() => {
    if (scrollableContentRef.current) {
      scrollableContentRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  // Availability loading advances step 1 outside the regular Next handler.
  // Keep every newly rendered step visible and announce it to keyboard users.
  useEffect(() => {
    if (currentStep === 1) return;

    const timeoutId = window.setTimeout(() => {
      scrollToTop();
      stepHeadingRef.current?.focus({ preventScroll: true });
    }, 400);

    return () => window.clearTimeout(timeoutId);
  }, [currentStep, scrollToTop]);

  // Enhanced navigation handlers
  const handleNext = useCallback(() => {
    if (currentStep === 2 && !bookingData.selectedTimeSlot) {
      toast.error(t('booking.selectTimeToContinue'), {
        icon: '⏰',
        style: { background: '#FEF2F2', color: '#DC2626' }
      });
      return;
    }

    if (bookingData.selectedTimeSlot && (!bookingData.selectedDate || !isFutureDeparture(
      toDateOnlyString(bookingData.selectedDate), bookingData.selectedTimeSlot.time, new Date(), tour.bookingCutoffMinutes))) {
      toast.error(t('booking.departureClosed'));
      setCurrentStep(1);
      return;
    }
    if (currentStep < 4) {
      setCurrentStep(s => s + 1);
      setAnimationKey(prev => prev + 1);
      // Scroll to top after step change
      setTimeout(scrollToTop, 100);
    }
  }, [currentStep, bookingData.selectedTimeSlot, bookingData.selectedDate, scrollToTop, tour.bookingCutoffMinutes, t]);

  const handleBack = useCallback(() => {
    if (currentStep > 1) {
      setCurrentStep(s => s - 1);
      setAnimationKey(prev => prev + 1);
      // Scroll to top after step change
      setTimeout(scrollToTop, 100);
    }
  }, [currentStep, scrollToTop]);

  const handleStepClick = useCallback((step: number) => {
    if (step <= currentStep || step === 1) {
      setCurrentStep(step);
      setAnimationKey(prev => prev + 1);
      // Scroll to top after step change
      setTimeout(scrollToTop, 100);
    }
  }, [currentStep, scrollToTop]);

  // Enhanced availability check
  const handleCheckAvailability = useCallback(async () => {
    if (!bookingData.selectedDate) {
      setError(t('booking.selectDateFirst'));
      toast.error(t('booking.selectDateFirst'), { icon: '📅' });
      return;
    }

    const totalGuests = bookingData.adults + bookingData.children + bookingData.infants;
    if (totalGuests === 0) {
      setError(t('booking.selectGuestRequired'));
      toast.error(t('booking.selectGuestRequired'), { icon: '👥' });
      return;
    }

    const maxSize = tourDisplayData?.maxGroupSize || 20;
    if (totalGuests > maxSize) {
      setError(t('booking.groupTooLarge', { max: maxSize }));
      toast.error(t('booking.groupTooLarge', { max: maxSize }), { icon: '⚠️' });
      return;
    }

    const selectedMonth = bookingData.selectedDate;
    const freshStopSales = await fetchStopSaleDates([
      { month: selectedMonth.getMonth() + 1, year: selectedMonth.getFullYear() },
    ]);
    const selectedDateKey = toDateOnlyString(bookingData.selectedDate);
    const latestStopSaleStatus = freshStopSales.days[selectedDateKey]?.status || stopSaleDates[selectedDateKey]?.status;

    if (latestStopSaleStatus === 'full') {
      setError(t('booking.dateClosed'));
      toast.error(t('booking.dateClosed'), { icon: '⛔' });
      return;
    }

    setError('');
    fetchAvailability(bookingData.selectedDate);
  }, [bookingData, tourDisplayData?.maxGroupSize, fetchAvailability, fetchStopSaleDates, stopSaleDates, t]);

  // Enhanced date selection
  const handleDateSelect = useCallback((date: Date) => {
    const dateKey = toDateOnlyString(date);
    const dayAvailability = calendarAvailability[dateKey];
    if (!hasLoadedStopSales || stopSaleLoadFailed || !dayAvailability || dayAvailability === 'full') return;
    setBookingData(prev => ({ ...prev, selectedDate: date, selectedTimeSlot: null }));
    setShowDatePicker(false);
    setAvailability(null);
    setCurrentStep(1);

    if (dayAvailability === 'low') {
      toast(t('booking.limitedAvailability'), {
        id: 'availability-toast',
        icon: '⚡',
        style: { background: '#FEF3C7', color: '#D97706' }
      });
    } else if (dayAvailability === 'high') {
      toast.success(t('booking.greatChoice'), {
        id: 'availability-toast',
        icon: '✨'
      });
    } else if (!dayAvailability) {
      // Absent from the availability map means this tour does not run that day.
      // The message used to say the opposite.
      toast(t('booking.noDeparturesThisDate'), {
        id: 'availability-toast',
        icon: '📅'
      });
    }
  }, [calendarAvailability, hasLoadedStopSales, stopSaleLoadFailed, t]);

  const handleTimeSlotSelect = useCallback(async (timeSlot: TimeSlot) => {
    if (!bookingData.selectedDate || !isFutureDeparture(toDateOnlyString(bookingData.selectedDate), timeSlot.time, new Date(), tour.bookingCutoffMinutes)) {
      toast.error(t('booking.departureClosed'));
      return;
    }
    if (timeSlot.available === 0) {
      toast.error(t('booking.timeSlotFullyBooked'));
      return;
    }

    let effectiveSlot = timeSlot;
    try {
      const selectedOption = findSelectedBookingOption(availability?.tourOptions, timeSlot);
      const tourId = tour._id || tour.id;
      if (selectedOption && selectedOption.id !== 'standard-default' && !selectedOption.pricingKey) {
        throw new CustomerNotice(t('booking.optionNotReady'));
      }
      if (tourId && bookingData.selectedDate) {
        const query = new URLSearchParams({
          date: toDateOnlyString(bookingData.selectedDate),
          time: timeSlot.time,
          optionKey: selectedOption?.pricingKey || 'standard',
        });
        const response = await fetch(`/api/tours/${tourId}/quote?${query}`, { cache: 'no-store' });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload?.error?.code || 'quote_unavailable');
        effectiveSlot = {
          ...timeSlot,
          price: payload.quote.prices.adult,
          guestPrices: payload.quote.prices,
          priceVersion: payload.quote.version,
          priceExecutionId: payload.quote.executionId,
          priceOverrideId: payload.quote.overrideId,
          priceSource: payload.quote.source === 'override' ? 'override' : 'catalogue',
        };
      }
    } catch (error: unknown) {
      toast.error(error instanceof CustomerNotice ? error.message : t('booking.livePriceUnavailable'));
      return;
    }

    const selectedOption = findSelectedBookingOption(availability?.tourOptions, effectiveSlot);
    const selectedOptionKey = selectedOption?.pricingKey || (selectedOption?.id === 'standard-default' ? 'standard' : null);
    setBookingData(prev => ({
      ...prev,
      selectedTimeSlot: effectiveSlot,
      selectedAddOns: Object.fromEntries(Object.entries(prev.selectedAddOns).filter(([addOnId]) => {
        const addOn = availability?.addOns.find((candidate) => candidate.id === addOnId);
        return Boolean(addOn && isAddOnAvailableForOption(addOn, selectedOptionKey));
      })),
    }));

    // Prevent duplicate toasts in React Strict Mode
    const toastId = `${timeSlot.id}-${timeSlot.time}`;
    if (lastToastTimeSlotRef.current !== toastId) {
      lastToastTimeSlotRef.current = toastId;
      toast.success(t('booking.departureSelected', { time: timeSlot.time }), {
        icon: '⏰',
        duration: 2000
      });

      // Reset after toast duration to allow future selections to show toast
      setTimeout(() => {
        lastToastTimeSlotRef.current = null;
      }, 2100);
    }
  }, [availability, bookingData.selectedDate, tour, t]);

  // Enhanced participant controls
  const handleParticipantChange = useCallback((type: 'adults' | 'children' | 'infants', increment: boolean) => {
    let capacityNotice: string | null = null;
    setBookingData(prev => {
      const currentCount = prev[type];
      const minValue = type === 'adults' ? 1 : 0;
      const maxValue = (tourDisplayData?.maxGroupSize || 20) - (prev.adults + prev.children + prev.infants - currentCount);

      let newCount = increment
        ? Math.min(maxValue, currentCount + 1)
        : Math.max(minValue, currentCount - 1);

      if (increment && newCount === currentCount && newCount < maxValue) {
        newCount = currentCount + 1;
      }

      const nextAdults = type === 'adults' ? newCount : prev.adults;
      const nextChildren = type === 'children' ? newCount : prev.children;
      const next = {
        ...prev,
        [type]: newCount,
        selectedAddOns: clampSelectedPerPersonAddOns(
          prev.selectedAddOns,
          availabilityRef.current?.addOns || [],
          nextAdults,
          nextChildren,
        ),
      };

      // A participant change can push the selected option outside its
      // capacity gates; an invalid selection must never survive silently
      // into checkout, so it is cleared in the same state transition.
      if (next.selectedTimeSlot) {
        const selectedOption = findSelectedBookingOption(
          availabilityRef.current?.tourOptions,
          next.selectedTimeSlot,
        );
        if (selectedOption) {
          const capacity = capacityAvailability(
            selectedOption,
            next.adults + next.children + next.infants,
          );
          if (!capacity.available) {
            const blocked = capacityMessage(capacity);
            capacityNotice = blocked ? t(...blocked) : null;
            return { ...next, selectedTimeSlot: null };
          }
        }
      }

      return next;
    });
    if (capacityNotice) {
      toast(t('booking.selectionCleared', { notice: capacityNotice }), { icon: 'ℹ️' });
    }
  }, [tourDisplayData?.maxGroupSize, t]);

  const getParticipantsText = useCallback(() => {
    const totalGuests = bookingData.adults + bookingData.children + bookingData.infants;
    // Built from translated nouns, with the casing each language authored —
    // lower-casing them in code turns German into "3 erwachsene, 1 kind".
    const text = `${totalGuests} ${totalGuests === 1 ? t('booking.participant') : t('booking.participants')}`;
    const details = [];

    if (bookingData.adults > 0) details.push(`${bookingData.adults} ${bookingData.adults > 1 ? t('booking.adults') : t('booking.adult')}`);
    if (bookingData.children > 0) details.push(`${bookingData.children} ${bookingData.children > 1 ? t('booking.children') : t('booking.child')}`);
    if (bookingData.infants > 0) details.push(`${bookingData.infants} ${bookingData.infants > 1 ? t('booking.infants') : t('booking.infant')}`);

    return details.length > 0 ? `${text} (${details.join(', ')})` : text;
  }, [bookingData, t]);

  // Enhanced add-on quantity management
  const handleAddOnQuantityChange = useCallback((addOnId: string, quantity: number) => {
    setBookingData(prev => {
      const selectedAddOns = { ...prev.selectedAddOns };
      if (quantity === 0) {
        delete selectedAddOns[addOnId];
      } else {
        selectedAddOns[addOnId] = quantity;
      }
      return { ...prev, selectedAddOns };
    });
  }, []);

  // Enhanced final booking actions
  const handleFinalAction = useCallback(async (action: 'cart' | 'checkout') => {
    if (isProcessing || !tourDisplayData) return;

    setIsProcessing(action);

    const loadingToast = toast.loading(
      action === 'checkout'
        ? t('booking.preparingBooking')
        : t('booking.addingToCart'),
      {
        position: 'bottom-center',
        style: { background: '#1F2937', color: 'white' }
      }
    );

    try {
      const selectedOption = findSelectedBookingOption(
        availability?.tourOptions,
        bookingData.selectedTimeSlot,
      );

      if (!selectedOption && !tourDisplayData) {
        throw new Error('Tour data not available.');
      }

      const selectedDateValue = bookingData.selectedDate;
      const selectedTimeSlot = bookingData.selectedTimeSlot;

      if (!selectedDateValue || !selectedTimeSlot) {
        throw new Error('Incomplete booking data.');
      }

      const normalizedDate = toDateOnlyString(selectedDateValue);
      if (!isFutureDeparture(normalizedDate, selectedTimeSlot.time, new Date(), tour.bookingCutoffMinutes)) {
        setCurrentStep(1);
        throw new Error('Bookings for this departure are closed. Choose another time or date.');
      }
      const selectedAddOns = clampSelectedPerPersonAddOns(
        bookingData.selectedAddOns,
        availability?.addOns || [],
        bookingData.adults,
        bookingData.children,
      );

      // Prepare add-on details for cart storage
      const selectedAddOnDetails: NonNullable<CartItem['selectedAddOnDetails']> = {};
      Object.keys(selectedAddOns).forEach(addOnId => {
        const addOnData = availability?.addOns.find(a => a.id === addOnId);
        if (addOnData) {
          selectedAddOnDetails[addOnId] = {
            id: addOnData.id,
            title: addOnData.title || addOnData.name || 'Tour enhancement',
            price: addOnData.price,
            category: addOnData.category || 'Experience',
            perGuest: addOnData.perGuest || false,
          };
        }
      });

      // Prepare selected booking option details
      const selectedBookingOptionDetails = selectedOption ? {
        id: selectedOption.id,
        pricingKey: selectedOption.id === 'standard-default' ? 'standard' : selectedOption.pricingKey,
        title: selectedOption.title,
        type: selectedOption.type,
        price: selectedTimeSlot.price,
        originalPrice: selectedOption.originalPrice,
        duration: selectedOption.duration,
        badge: selectedOption.badge,
      } : undefined;
      // Display-only mirror of the server's unit pricing so the cart and
      // checkout summaries can show the stepped unit charge; the server
      // re-derives the authoritative value from the stored option.
      const cartUnitPricingQuote = selectedOption
        ? unitPricingForOption(selectedOption, selectedTimeSlot.price)
        : null;
      const cartUnitPricing = cartUnitPricingQuote
        ? { unitSize: cartUnitPricingQuote.unitSize, unitPrice: cartUnitPricingQuote.unitPrice }
        : null;

      if (!selectedBookingOptionDetails?.pricingKey) {
        throw new Error('The selected booking option is not ready for checkout. Please choose another option.');
      }

      // Prepare the cart item
      const newCartItem = {
        ...tourDisplayData,
        id: tourDisplayData.id,
        uniqueId: `${tourDisplayData.id}-${selectedBookingOptionDetails.pricingKey}-${normalizedDate}-${selectedTimeSlot.id}-${JSON.stringify(selectedAddOns)}`,
        quantity: bookingData.adults,
        childQuantity: bookingData.children,
        infantQuantity: bookingData.infants,
        selectedDate: normalizedDate,
        selectedTime: selectedTimeSlot.time,
        selectedAddOns,
        addOnQuantityVersion: ADD_ON_QUANTITY_VERSION,
        selectedAddOnDetails,
        selectedBookingOption: selectedBookingOptionDetails,
        guestPrices: selectedTimeSlot.guestPrices,
        unitPricing: cartUnitPricing,
        priceVersion: selectedTimeSlot.priceVersion,
        priceExecutionId: selectedTimeSlot.priceExecutionId,
        priceOverrideId: selectedTimeSlot.priceOverrideId,
        priceSource: selectedTimeSlot.priceSource,
        price: selectedTimeSlot.price,
        originalPrice: selectedOption?.originalPrice || tourDisplayData.originalPrice,
        discountPrice: selectedTimeSlot.price,
        totalPrice: 0,
      };

      addToCart(newCartItem as unknown as CartItem, false);

      toast.dismiss(loadingToast);
      onClose();

      await new Promise(resolve => setTimeout(resolve, 300));

      if (action === 'checkout') {
        toast.success(t('booking.redirectingToCheckout'), {
          icon: '🔒',
          duration: 1500,
          style: { background: '#10B981', color: 'white' }
        });
        // Redirect to intermediate loading page with tour name
        const tourTitle = encodeURIComponent(tourDisplayData.title || tour.title);
        // Show the customer what they are buying, not stock filler.
        const imageParam = tourDisplayData.image ? `&image=${encodeURIComponent(tourDisplayData.image)}` : '';
        router.push(`/redirecting?to=/checkout&tour=${tourTitle}${imageParam}`);
      } else {
        toast.success(t('booking.addedToCartMore'), {
          duration: 6000,
          position: 'bottom-center',
          style: { background: '#059669', color: 'white' }
        });
      }
    } catch {
      toast.dismiss(loadingToast);
      toast.error(t('booking.somethingWentWrong'));
    } finally {
      setIsProcessing(false);
    }
  }, [isProcessing, onClose, router, bookingData, availability, tourDisplayData, addToCart, tour.bookingCutoffMinutes, tour.title, t]);

  const formatDate = useCallback((date: Date) => {
    return date.toLocaleDateString(`${locale}-u-nu-latn`, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric'
    });
  }, [locale]);

  // Handle editing from final step
  const handleEditClick = useCallback((section: 'date' | 'guests') => {
    switch (section) {
      case 'date':
        setShowDatePicker(true);
        setCurrentStep(1);
        break;
      case 'guests':
        setShowParticipantsDropdown(true);
        setCurrentStep(1);
        break;
    }
    setAnimationKey(prev => prev + 1);
  }, []);

  // Scrolling logic
  useEffect(() => {
    if (showDatePicker && datePickerRef.current && scrollableContentRef.current) {
      setTimeout(() => {
        const scrollContainer = scrollableContentRef.current;
        const elementToScrollTo = datePickerRef.current;
        // The drawer may have moved on to the options step within the delay.
        if (!scrollContainer || !elementToScrollTo) return;

        scrollContainer.scrollTo({
          top: elementToScrollTo.offsetTop,
          behavior: 'smooth'
        });
      }, 150);
    }
  }, [showDatePicker]);

  useEffect(() => {
    if (showParticipantsDropdown && participantsRef.current && scrollableContentRef.current) {
      setTimeout(() => {
        const scrollContainer = scrollableContentRef.current;
        const elementToScrollTo = participantsRef.current;

        scrollContainer!.scrollTo({
          top: elementToScrollTo!.offsetTop,
          behavior: 'smooth'
        });
      }, 150);
    }
  }, [showParticipantsDropdown]);

  // Click outside handler
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      
      if (showParticipantsDropdown && 
          !target.closest('.participants-dropdown') && 
          !target.closest('.participants-content')) {
        setShowParticipantsDropdown(false);
      }
      
      if (showDatePicker && 
          !target.closest('.date-picker-dropdown') && 
          !target.closest('.date-picker-content')) {
        setShowDatePicker(false);
      }
    };

    if (isOpen && (showParticipantsDropdown || showDatePicker)) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen, showParticipantsDropdown, showDatePicker]);

  // Step content renderer
  const renderStepContent = () => {
    if (isLoading) {
      return (
        <div className="space-y-6 p-4 sm:p-6">
          <div className="animate-pulse">
            <div className="h-6 bg-gray-200 rounded-full w-2/3 mb-4"></div>
            <div className="h-24 bg-gray-200 rounded-2xl mb-4"></div>
            <div className="h-4 bg-gray-200 rounded-full w-1/3 mb-4"></div>
            <div className="h-16 bg-gray-200 rounded-2xl"></div>
          </div>
        </div>
      );
    }

    const contentVariants = {
      enter: { opacity: 0, x: 20 },
      center: { opacity: 1, x: 0 },
      exit: { opacity: 0, x: -20 }
    };

    switch (currentStep) {
      case 1:
        return (
          <motion.div
            key={`step1-${animationKey}`}
            variants={contentVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.3 }}
            className="space-y-3 p-3 sm:space-y-4 sm:p-6"
          >
            {/* Tour info chips */}
            <div className="flex items-center gap-2 mb-4 flex-wrap">
              {tourDisplayData?.ratingLabel && (
                <div className="bg-blue-100 text-blue-700 px-3 py-1 rounded-full text-xs font-semibold flex items-center gap-1">
                  <Star size={14} className="text-blue-500 fill-current" />
                  {tourDisplayData.ratingLabel}
                </div>
              )}
              {/* Group size only when the trip sets one (it fell back to an invented 15). */}
              {typeof tour.maxGroupSize === 'number' && tour.maxGroupSize > 0 && (
                <div className="bg-red-100 text-red-700 px-3 py-1 rounded-full text-xs font-semibold flex items-center gap-1">
                  <Users size={14} className="text-red-500" />
                  {t('booking.maxGuests', { count: tour.maxGroupSize })}
                </div>
              )}
            </div>

            {/* Compact Price Section */}
            <div className="flex justify-between items-center bg-gray-100 rounded-2xl p-4 text-gray-800 border border-gray-200">
              {headlinePricing ? (
              <div>
                {headlinePricing.discountApplied && (
                  <span className="text-sm text-gray-500 line-through block">
                    {formatPrice(headlinePricing.originalPrice)}
                  </span>
                )}
                <span className="text-2xl sm:text-3xl font-bold text-red-600 block">
                  {formatPrice(headlinePricing.price)}
                </span>
                {percentageOff(headlinePricing.originalPrice, headlinePricing.price) > 0 && (
                  <span className="mt-1 inline-flex rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">
                    {t('tourPage.percentOff', { discount: percentageOff(headlinePricing.originalPrice, headlinePricing.price) })}
                  </span>
                )}
                <span className="text-xs text-gray-500">{t(headlineUnit === 'person' ? 'booking.perPersonShort' : `price.${PRICE_UNIT_KEYS[headlineUnit]}`)}</span>
              </div>
              ) : (
                <span className="text-xl font-bold text-slate-700" data-price-state="on-request">{t('price.onRequest')}</span>
              )}
              {headlinePricing && (
              <div className="flex items-center gap-2 text-green-700 font-semibold bg-green-100 px-3 py-1 rounded-full text-sm">
                <BadgeDollarSign size={16} />
                <span>{t('booking.greatValue')}</span>
              </div>
              )}
            </div>

            {/* Compact Highlights */}
            <div className="grid grid-cols-1 gap-2">
              {tourDisplayData?.highlights?.slice(0, 2).map((highlight, index) => (
                <div key={index} className="flex items-center gap-2 bg-gray-50 rounded-full p-2">
                  <CheckCircle size={14} className="text-green-500 flex-shrink-0" />
                  <span className="text-xs text-gray-700 font-medium leading-tight">{highlight}</span>
                </div>
              ))}
              {tourDisplayData?.highlights && tourDisplayData.highlights.length > 2 && (
                <div className="text-xs text-red-600 font-medium text-center">
                  +{tourDisplayData.highlights.length - 2} {t('booking.moreBenefits')}
                </div>
              )}
            </div>

            {/* Date Picker */}
            <div ref={datePickerRef} className="date-picker-dropdown">
              <h3 className="font-semibold text-gray-800 mb-2 text-sm">1. {t('booking.selectYourDate')}</h3>
              <div className="relative">
                <motion.button
                  onClick={() => setShowDatePicker(!showDatePicker)}
                  className="w-full flex items-center justify-between p-3 border-2 border-gray-200 rounded-2xl bg-white text-left hover:border-red-300 transition-all shadow-sm"
                >
                  <div className="flex items-center gap-2">
                    <Calendar size={18} className="text-red-500 flex-shrink-0" />
                    <div>
                      <div className="font-medium text-gray-800 text-sm">
                        {bookingData.selectedDate ? formatDate(bookingData.selectedDate) : t('booking.chooseDate')}
                      </div>
                    </div>
                  </div>
                  <ChevronDown size={18} className={`text-gray-400 transition-transform ${showDatePicker ? 'rotate-180' : ''}`} />
                </motion.button>
                <AnimatePresence>
                  {showDatePicker && (
                    <motion.div
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      className="relative mt-2 z-30 sm:absolute sm:top-full sm:left-0 sm:right-0 date-picker-content"
                    >
                      <CalendarWidget
                        selectedDate={bookingData.selectedDate}
                        onDateSelect={handleDateSelect}
                        availabilityData={calendarAvailability}
                        availableDays={tour?.availability?.availableDays}
                        hasLoadedStopSales={hasLoadedStopSales}
                        stopSaleLoadFailed={stopSaleLoadFailed}
                        onRetryStopSales={retryStopSales}
                        onMonthChange={setCalendarMonth}
                        visibleMonth={calendarMonth}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Participants */}
            <div ref={participantsRef} className="participants-dropdown">
              <h3 className="font-semibold text-gray-800 mb-2 text-sm">2. {t('booking.howManyParticipants')}</h3>
              <div className="relative">
                <motion.button
                  onClick={() => setShowParticipantsDropdown(!showParticipantsDropdown)}
                  className="w-full flex items-center justify-between p-3 border-2 border-gray-200 rounded-2xl bg-white text-left hover:border-red-300 transition-all shadow-sm"
                >
                  <div className="flex items-center gap-2">
                    <Users size={18} className="text-red-500 flex-shrink-0" />
                    <div>
                      <div className="font-medium text-gray-800 text-sm">
                        {getParticipantsText()}
                      </div>
                    </div>
                  </div>
                  <ChevronDown size={18} className={`text-gray-400 transition-transform ${showParticipantsDropdown ? 'rotate-180' : ''}`} />
                </motion.button>
                <AnimatePresence>
                  {showParticipantsDropdown && (
                    <motion.div
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      className="relative mt-2 bg-white border border-gray-200 rounded-xl shadow-sm z-30 p-3 sm:absolute sm:top-full sm:left-0 sm:right-0 sm:border-2 sm:rounded-2xl sm:shadow-xl sm:p-4 participants-content"
                    >
                      <div className="space-y-3">
                        {/* Adult Counter */}
                        <div className="flex items-center justify-between">
                          <div className="flex-1 pr-3">
                            <div className="font-medium text-gray-800 text-sm">{t('booking.adults')}</div>
                            <div className="text-xs text-gray-500">{t('booking.ageAdultRange')}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <motion.button
                              onClick={() => handleParticipantChange('adults', false)}
                              disabled={bookingData.adults <= 1}
                              className="w-8 h-8 rounded-full border-2 border-gray-300 flex items-center justify-center disabled:opacity-50 text-sm"
                            >
                              <Minus size={14} />
                            </motion.button>
                            <span className="w-6 text-center font-bold text-sm">{bookingData.adults}</span>
                            <motion.button
                              onClick={() => handleParticipantChange('adults', true)}
                              className="w-8 h-8 rounded-full border-2 border-red-500 text-red-500 flex items-center justify-center text-sm"
                            >
                              <Plus size={14} />
                            </motion.button>
                          </div>
                        </div>
                        {/* Children Counter */}
                        <div className="flex items-center justify-between">
                          <div className="flex-1 pr-3">
                            <div className="font-medium text-gray-800 text-sm">{t('booking.children')}</div>
                            <div className="text-xs text-gray-500">{t('booking.ageChildRange')}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <motion.button
                              onClick={() => handleParticipantChange('children', false)}
                              disabled={bookingData.children <= 0}
                              className="w-8 h-8 rounded-full border-2 border-gray-300 flex items-center justify-center disabled:opacity-50 text-sm"
                            >
                              <Minus size={14} />
                            </motion.button>
                            <span className="w-6 text-center font-bold text-sm">{bookingData.children}</span>
                            <motion.button
                              onClick={() => handleParticipantChange('children', true)}
                              className="w-8 h-8 rounded-full border-2 border-red-500 text-red-500 flex items-center justify-center text-sm"
                            >
                              <Plus size={14} />
                            </motion.button>
                          </div>
                        </div>
                        {/* Infants Counter */}
                        <div className="flex items-center justify-between">
                          <div className="flex-1 pr-3">
                            <div className="font-medium text-gray-800 text-sm">{t('booking.infants')}</div>
                            <div className="text-xs text-gray-500">{t('booking.ageInfantRange')}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <motion.button
                              onClick={() => handleParticipantChange('infants', false)}
                              disabled={bookingData.infants <= 0}
                              className="w-8 h-8 rounded-full border-2 border-gray-300 flex items-center justify-center disabled:opacity-50 text-sm"
                            >
                              <Minus size={14} />
                            </motion.button>
                            <span className="w-6 text-center font-bold text-sm">{bookingData.infants}</span>
                            <motion.button
                              onClick={() => handleParticipantChange('infants', true)}
                              className="w-8 h-8 rounded-full border-2 border-red-500 text-red-500 flex items-center justify-center text-sm"
                            >
                              <Plus size={14} />
                            </motion.button>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {error && (
              <p className="text-red-500 text-center text-sm">{error}</p>
            )}
          </motion.div>
        );

      case 2:
        return (
          <motion.div
            key={`step2-${animationKey}`}
            variants={contentVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.3 }}
            className="space-y-6 p-4 sm:p-6"
          >
            <h2 ref={stepHeadingRef} tabIndex={-1} className="text-xl sm:text-2xl font-bold text-gray-800 mb-2 focus:outline-none">{t('booking.tourOptions')}</h2>
            <p className="text-gray-600 mb-6">{t('booking.selectBestOption')} {getParticipantsText()}.</p>
            {availability?.tourOptions.map(option => (
              <TourOptionCard
                key={option.id}
                option={option}
                onSelect={handleTimeSlotSelect}
                selectedTimeSlot={bookingData.selectedTimeSlot}
                adults={bookingData.adults}
                childCount={bookingData.children}
                infantCount={bookingData.infants}
                tour={tour}
                collapsible={(availability?.tourOptions.length || 0) > 1}
                expanded={effectiveExpandedOptionId === option.id}
                onToggleExpanded={() => toggleOptionExpanded(option.id)}
              />
            ))}
          </motion.div>
        );

      case 3:
        return (
          <motion.div
            key={`step3-${animationKey}`}
            variants={contentVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.3 }}
            className="space-y-6 p-4 sm:p-6"
          >
            <h2 ref={stepHeadingRef} tabIndex={-1} className="text-xl sm:text-2xl font-bold text-gray-800 mb-2 focus:outline-none">{t('booking.enhanceYourExperience')}</h2>
            <p className="text-gray-600 mb-6">{t('booking.enhanceDescription')}</p>
            <div className="space-y-5 sm:space-y-6">
              {availableAddOnGroups.map((group) => (
                <section key={group.key} className="space-y-4" aria-label={group.title || 'Optional extras'}>
                  {group.title && (
                    <div className="flex items-center gap-3">
                      <div className="h-px flex-1 bg-slate-200" />
                      <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-slate-600">{group.title}</h3>
                      <div className="h-px flex-1 bg-slate-200" />
                    </div>
                  )}
                  {group.addOns.map(addOn => (
                    <AddOnCard
                      key={addOn.id}
                      addOn={addOn}
                      quantity={bookingData.selectedAddOns[addOn.id] || 0}
                      onQuantityChange={handleAddOnQuantityChange}
                      guestCount={bookingData.adults + bookingData.children}
                    />
                  ))}
                </section>
              ))}
              {availableAddOns.length === 0 && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center text-sm text-slate-600">
                  No add-ons are available for this booking option.
                </div>
              )}
            </div>
          </motion.div>
        );

      case 4:
        return (
          <motion.div
            key={`step4-${animationKey}`}
            variants={contentVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.3 }}
            className="space-y-6 p-4 sm:p-6"
          >
            <h2 ref={stepHeadingRef} tabIndex={-1} className="text-xl sm:text-2xl font-bold text-gray-800 mb-2 focus:outline-none">{t('booking.review')}</h2>
            <p className="text-gray-600 mb-6">{t('booking.reviewDescription')}</p>

            <BookingSummaryCard
              bookingData={bookingData}
              tour={tourDisplayData}
              availability={availability}
              onEditClick={handleEditClick}
            />

            {/* Add-ons Summary */}
            {Object.keys(bookingData.selectedAddOns).length > 0 && (
              <div className="bg-gradient-to-br from-purple-50 to-indigo-50 border border-purple-200 rounded-2xl p-4 sm:p-6">
                <h3 className="text-lg font-bold text-purple-900 mb-4 flex items-center gap-2">
                  <Sparkles size={20} className="text-purple-600" />
                  Tour Enhancements
                </h3>
                <div className="space-y-3">
                  {Object.entries(bookingData.selectedAddOns).map(([addOnId, quantity]) => {
                    const addOn = availability?.addOns.find(a => a.id === addOnId);
                    if (!addOn) return null;
                    
                    const IconComponent = addOn.icon || Gift;
                    const addOnUnits = addOn.perGuest
                      ? clampAddOnQuantity(quantity, perPersonAddOnLimit(bookingData.adults, bookingData.children))
                      : quantity;
                    const totalPrice = addOn.price * addOnUnits;
                    
                    return (
                      <div key={addOnId} className="flex items-center gap-3 bg-white p-3 rounded-2xl">
                        <div className="w-8 h-8 bg-purple-100 rounded-full flex items-center justify-center">
                          <IconComponent size={16} className="text-purple-600" />
                        </div>
                        <div className="flex-1">
                          <div className="font-semibold text-gray-800 text-sm">{addOn.title}</div>
                          <div className="text-xs text-gray-500">{addOnCategoryLabel(addOn.category, t)}{addOn.perGuest && ` · ${addOnUnits} × ${formatPrice(addOn.price)}`}</div>
                        </div>
                        <div className="text-right">
                          <div className="font-bold text-purple-600">{formatPrice(totalPrice)}</div>
                          {Number(addOn.savings) > 0 && (
                            <div className="text-xs text-green-600">
                              {t('price.save')} {formatPrice((addOn.savings ?? 0) * addOnUnits)}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Price Breakdown */}
            <div className="bg-white rounded-2xl p-4 sm:p-6 border border-gray-200 shadow-lg">
              <h3 className="font-bold text-gray-800 text-lg mb-4 flex items-center gap-2">
                <Calculator size={20} className="text-green-600" />
                {t('booking.priceBreakdown')}
              </h3>
              <div className="space-y-2">
                <div className="flex justify-between text-gray-600">
                  <span>{t('booking.tourPrice')} ({tourPriceLabel})</span>
                  <span>{formatPrice(subtotal)}</span>
                </div>
                {addOnsTotal > 0 && (
                  <div className="flex justify-between text-gray-600">
                    <span>{t('booking.addOns')} ({Object.keys(bookingData.selectedAddOns).length})</span>
                    <span>{formatPrice(addOnsTotal)}</span>
                  </div>
                )}
                {totalSavings > 0 && (
                  <div className="flex justify-between text-green-700 font-medium">
                    <span>{t('booking.totalSavings')}</span>
                    <span>-{formatPrice(totalSavings)}</span>
                  </div>
                )}
                <div className="h-px bg-gray-200 my-2"></div>
                <div className="flex justify-between text-xl font-bold text-gray-800">
                  <span>{t('booking.total')}</span>
                  <span className="text-red-600">{formatPrice(total)}</span>
                </div>
              </div>
            </div>

            {/* Trust Badges */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <div className="flex items-center gap-2 bg-green-50 p-3 sm:p-4 rounded-full">
                <Shield size={20} className="text-green-600" />
                <span className="text-sm font-medium text-green-800">{t('booking.securePayment')}</span>
              </div>
              <div className="flex items-center gap-2 bg-red-50 p-3 sm:p-4 rounded-full">
                <Clock size={20} className="text-red-600" />
                <span className="text-sm font-medium text-red-800">{t('booking.tieredCancellation')}</span>
              </div>
            </div>
          </motion.div>
        );

      default:
        return null;
    }
  };

  if (!tour || !tourDisplayData) return null;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          ref={dialogRef}
          className="fixed inset-0 z-[999999] flex justify-end"
          aria-modal="true"
          role="dialog"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />

          <motion.div
            data-testid="booking-drawer-shell"
            className="relative isolate bg-white h-[100dvh] min-h-0 w-[100dvw] max-w-none sm:h-full sm:w-full sm:max-w-md shadow-2xl flex flex-col overflow-hidden"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
          >
            {/* Header */}
            <div
              data-testid="booking-drawer-header"
              className="relative z-20 flex flex-shrink-0 items-center justify-between p-3 sm:p-4 border-b border-gray-200 bg-white"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                {currentStep > 1 && (
                  <motion.button
                    onClick={handleBack}
                    className="p-2 text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                  >
                    <BackIcon size={20} />
                  </motion.button>
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold text-gray-800 text-lg">
                    {currentStep === 1 ? t('booking.startYourBooking') : t('booking.customizeYourTrip')}
                  </h3>
                  {tourDisplayData && (
                    <p className="text-xs text-gray-500 line-clamp-1">{tourDisplayData.title}</p>
                  )}
                </div>
              </div>
              <motion.button
                onClick={onClose}
                aria-label={t('booking.closeDrawer')}
                className="flex-shrink-0 p-2 text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
              >
                <X size={20} />
              </motion.button>
            </div>

            {/* Steps Progress Indicator */}
            <StepsIndicator
              currentStep={currentStep}
              onStepClick={handleStepClick}
              isClickable={currentStep >= 2}
            />

            <div
              data-testid="booking-drawer-scroll-boundary"
              className="relative flex-1 min-h-0 overflow-hidden bg-white"
            >
              <div
                ref={scrollableContentRef}
                data-testid="booking-drawer-scroll-region"
                className="h-full touch-pan-y overflow-y-auto overscroll-contain scroll-pt-4 scroll-pb-4 [-webkit-overflow-scrolling:touch] [scrollbar-gutter:stable]"
              >
                <AnimatePresence mode="wait">
                  {renderStepContent()}
                </AnimatePresence>
              </div>
              <div data-testid="booking-drawer-top-guard" aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-10 h-3 bg-gradient-to-b from-white to-transparent" />
              <div data-testid="booking-drawer-bottom-guard" aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-3 bg-gradient-to-t from-white to-transparent" />
            </div>

            {/* Footer Actions */}
            <AnimatePresence>
              {/* Fixed Action Button for Step 1 */}
              {currentStep === 1 && (
                <motion.div
                  data-testid="booking-drawer-footer"
                  initial={{ opacity: 0, y: 50 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 50 }}
                  className="relative z-20 flex-shrink-0 bg-white border-t border-gray-200 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-4 shadow-lg"
                >
                  <motion.button
                    onClick={handleCheckAvailability}
                    disabled={!bookingData.selectedDate || (bookingData.adults + bookingData.children + bookingData.infants === 0) || isLoading}
                    className="w-full min-h-12 bg-red-600 text-white text-sm sm:text-base font-bold py-3 rounded-full transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="animate-spin" size={18} />
                        <span>{t('booking.checkingAvailability')}</span>
                      </>
                    ) : (
                      <>
                        <Sparkles size={18} />
                        <span>{t('booking.findMyAdventure')}</span>
                      </>
                    )}
                  </motion.button>
                </motion.div>
              )}

              {/* Footer with Price and Actions - Only for Steps 2+ */}
              {currentStep > 1 && (
                <motion.div
                  data-testid="booking-drawer-footer"
                  initial={{ opacity: 0, y: 50 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 50 }}
                  className="relative z-20 flex-shrink-0 bg-white border-t border-gray-200 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-4 shadow-lg"
                >
                  {/* Price Display */}
                  <div className="flex items-center justify-between mb-4">
                    <BookingFooterTotal total={total} totalSavings={totalSavings} isFrom={totalIsFrom} />
                    
                    {/* Action Buttons */}
                    <div className="flex gap-2">
                      {currentStep < 4 && (
                        <motion.button
                          onClick={handleNext}
                          disabled={isLoading || (currentStep === 2 && !bookingData.selectedTimeSlot)}
                          className="flex items-center gap-2 px-6 py-3 bg-red-600 text-white font-bold rounded-full disabled:opacity-50 shadow-lg"
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                        >
                          {t('booking.continue')} <ContinueIcon size={18} />
                        </motion.button>
                      )}
                      
                      {currentStep === 4 && (
                        <>
                          <motion.button
                            onClick={() => handleFinalAction('cart')}
                            disabled={!!isProcessing}
                            className="flex items-center gap-2 px-4 py-2 border border-red-600 text-red-600 font-bold rounded-full disabled:opacity-50"
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                          >
                            <ShoppingCart size={18} /> {t('booking.addToCart')}
                          </motion.button>
                          <motion.button
                            onClick={() => handleFinalAction('checkout')}
                            disabled={!!isProcessing}
                            className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white font-bold rounded-full disabled:opacity-50 shadow-lg"
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                          >
                            {isProcessing === 'checkout' ? (
                              <Loader2 className="animate-spin" size={18} />
                            ) : (
                              <CreditCard size={18} />
                            )}
                            {t('booking.bookNow')}
                          </motion.button>
                        </>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default BookingSidebar;
