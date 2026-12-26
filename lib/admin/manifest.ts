import type { BookingStatus } from '@/lib/models/Booking';
import { bookingGuestName } from '@/lib/bookings/addressOwner';

/** Older records can hold lowercase statuses. */
export const NOT_TRAVELLING = ['Cancelled', 'Refunded', 'cancelled', 'refunded'] as string[] as BookingStatus[];

export interface ManifestSource {
  _id: unknown;
  bookedForName?: string;
  bookingReference?: string;
  user?: { firstName?: string; lastName?: string; email?: string; phone?: string | null } | null;
  time?: string;
  guests?: number;
  adultGuests?: number;
  childGuests?: number;
  infantGuests?: number;
  status?: string;
  paymentStatus?: string;
  customerPhone?: string | null;
  selectedBookingOption?: { title?: string } | null;
  pickupLocation?: string;
  pickupAddress?: string;
  hotelPickupDetails?: string;
  hotelPickupLocation?: { address?: string } | null;
  specialRequests?: string;
}

export interface ManifestRow {
  id: string;
  reference: string;
  name: string;
  email: string;
  phone: string;
  time: string;
  guests: number;
  party: string;
  option: string;
  pickup: string;
  requests: string;
  confirmed: boolean;
}

const plural = (count: number | undefined, one: string, many: string) =>
  (count && count > 0 ? `${count} ${count === 1 ? one : many}` : '');

/** Only what the day's guide needs: no payment ids, prices or internal notes. */
export function toManifestRow(booking: ManifestSource): ManifestRow {
  const user = booking.user || {};
  return {
    id: String(booking._id),
    reference: booking.bookingReference || '',
    name: bookingGuestName(booking, user) || 'Name not given',
    email: user.email || '',
    phone: booking.customerPhone || user.phone || '',
    time: booking.time || '',
    guests: Number(booking.guests) || 0,
    party: [
      plural(booking.adultGuests, 'adult', 'adults'),
      plural(booking.childGuests, 'child', 'children'),
      plural(booking.infantGuests, 'infant', 'infants'),
    ].filter(Boolean).join(', '),
    option: booking.selectedBookingOption?.title || '',
    pickup: booking.hotelPickupDetails || booking.pickupLocation || booking.pickupAddress || booking.hotelPickupLocation?.address || '',
    requests: booking.specialRequests || '',
    confirmed: !/^pending$/i.test(booking.status || ''),
  };
}
