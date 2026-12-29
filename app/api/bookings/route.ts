// app/api/bookings/route.ts
import { withAdminAudit } from '@/lib/admin/adminAudit';
import { NextResponse } from 'next/server';
import { NextRequest } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import Booking from '@/lib/models/Booking';
import User from '@/lib/models/user';
import { requireAdminAuth } from '@/lib/auth/adminAuth';
import { bookingLocale, customerOption, customerTour, customerTourPopulate } from '@/lib/bookings/customerTour';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { authenticateCustomerSession } from '@/lib/auth/customerSession';
import type { PopulatedBookingUser } from '@/lib/types/populatedBooking';
import { bookingsVisibleTo } from '@/lib/bookings/addressOwner';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const isAdmin = searchParams.get('admin') === 'true';
    const requestedLimit = Number.parseInt(searchParams.get('limit') || '50', 10);
    const requestedPage = Number.parseInt(searchParams.get('page') || '1', 10);
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 100)
      : 50;
    const page = Number.isFinite(requestedPage) ? Math.max(requestedPage, 1) : 1;
    const status = searchParams.get('status');

    const query: Record<string, unknown> = { ...DEFAULT_TENANT_FILTER };
    let addressConfirmed: boolean | undefined;

    if (isAdmin) {
      const adminAuth = await requireAdminAuth(request, {
        permissions: ['manageBookings'],
      });
      if (adminAuth instanceof NextResponse) {
        return adminAuth;
      }

      if (status) {
        query.status = status;
      }
    } else {
      const authentication = await authenticateCustomerSession(request);
      if (!authentication.success) return NextResponse.json({ success: false, error: authentication.error }, { status: authentication.statusCode });
      Object.assign(query, bookingsVisibleTo(authentication.user));
      addressConfirmed = authentication.user.emailVerified === true;
    }

    await dbConnect();

    const locale = bookingLocale(request);
    const skip = (page - 1) * limit;

    const [bookings, totalCount] = await Promise.all([
      Booking.find(query)
      .populate(customerTourPopulate(locale))
      .populate({
        path: 'user',
        model: User,
        select: 'firstName lastName email name',
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
      Booking.countDocuments(query),
    ]);

    const totalPages = Math.ceil(totalCount / limit);

    const transformedBookings = bookings.map((booking) => {
      const user = booking.user as unknown as PopulatedBookingUser | null;
      return {
        ...booking,
        id: booking._id,
        bookingDate: booking.date,
        bookingTime: booking.time,
        participants: booking.guests,
        // A booking outlives its tour: the customer still sees what they paid for.
        tour: customerTour(booking.tour, locale),
        selectedBookingOption: customerOption(booking.selectedBookingOption, booking.tour, locale),
        user: user ? {
          ...user,
          id: user._id,
          name: user.name || `${user.firstName || ''} ${user.lastName || ''}`.trim(),
        } : null,
      };
    });

    return NextResponse.json({
      success: true,
      data: transformedBookings,
      // Tells nothing about hidden bookings: it is the same for every unconfirmed account.
      ...(addressConfirmed === undefined ? {} : { addressConfirmed }),
      pagination: {
        currentPage: page,
        totalPages,
        totalCount,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });

  } catch (error: unknown) {
    console.error('Failed to fetch bookings:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch bookings',
        message: process.env.NODE_ENV === 'development' ? (error as Error).message : undefined,
      },
      { status: 500 }
    );
  }
}

async function POSTHandler(_request: NextRequest) {
  // Booking creation must go through /api/checkout, where catalogue prices,
  // discounts, and payment status are verified server-side. This legacy route
  // previously trusted totalPrice and created Confirmed bookings directly.
  return NextResponse.json(
    { success: false, error: 'Direct booking creation is disabled. Use checkout.' },
    { status: 405, headers: { Allow: 'GET' } },
  );
}

export const POST = withAdminAudit(POSTHandler);
