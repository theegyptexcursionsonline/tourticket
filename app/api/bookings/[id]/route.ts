// app/api/bookings/[id]/route.ts
import { isRecordId } from '@/lib/utils/recordId';
import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import Booking from '@/lib/models/Booking';
import User from '@/lib/models/user';
import { authenticateCustomerSession } from '@/lib/auth/customerSession';
import { bookingLocale, customerOption, customerTour, customerTourPopulate } from '@/lib/bookings/customerTour';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import type { PopulatedBookingUser } from '@/lib/types/populatedBooking';
import { bookingsVisibleTo } from '@/lib/bookings/addressOwner';

// GET - Fetch a single booking by ID (user must own the booking)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  await dbConnect();

  try {
    const authentication = await authenticateCustomerSession(request);
    if (!authentication.success) return NextResponse.json({ success: false, message: authentication.error }, { status: authentication.statusCode });

    const { id } = await params;
    if (!isRecordId(id)) {
      return NextResponse.json({ success: false, message: 'A valid booking ID is required' }, { status: 400 });
    }

    const locale = bookingLocale(request);
    const booking = await Booking.findOne({ _id: id, ...bookingsVisibleTo(authentication.user), ...DEFAULT_TENANT_FILTER })
      .populate(customerTourPopulate(locale))
      .populate({
        path: 'user',
        model: User,
        select: 'firstName lastName email name',
      })
      .lean();

    if (!booking) {
      return NextResponse.json(
        { success: false, message: 'Booking not found' },
        { status: 404 }
      );
    }

    const bookingUser = booking.user as unknown as PopulatedBookingUser;

    // Verify ownership
    if (bookingUser._id.toString() !== String(authentication.user._id)) {
      return NextResponse.json(
        { success: false, message: 'Not authorized to view this booking' },
        { status: 403 }
      );
    }

    // Transform the booking data
    const transformedBooking = {
      ...booking,
      id: booking._id,
      bookingDate: booking.date,
      bookingTime: booking.time,
      participants: booking.guests,
      tour: customerTour(booking.tour, locale),
      selectedBookingOption: customerOption(booking.selectedBookingOption, booking.tour, locale),
      user: bookingUser ? {
        ...bookingUser,
        id: bookingUser._id,
        name: bookingUser.name || `${bookingUser.firstName || ''} ${bookingUser.lastName || ''}`.trim(),
      } : null,
    };

    return NextResponse.json({
      success: true,
      data: transformedBooking,
    });

  } catch (error: unknown) {
    console.error('Failed to fetch booking:', error);
    return NextResponse.json(
      { 
        success: false, 
        message: 'Failed to fetch booking',
        error: process.env.NODE_ENV === 'development' ? (error as Error).message : undefined,
      },
      { status: 500 }
    );
  }
}
