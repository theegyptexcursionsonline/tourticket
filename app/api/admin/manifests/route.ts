// app/api/admin/manifests/route.ts
import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import Booking from '@/lib/models/Booking';
import Tour from '@/lib/models/Tour';
import User from '@/lib/models/user';
import { verifyAdmin } from '@/lib/auth/verifyAdmin';
import { isRecordId } from '@/lib/utils/recordId';
import { NOT_TRAVELLING, toManifestRow, type ManifestSource } from '@/lib/admin/manifest';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';

export async function GET(request: NextRequest) {
  // Verify admin authentication
  const auth = await verifyAdmin(request);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(request.url);
  const tourId = searchParams.get('tourId');
  const date = searchParams.get('date');
  if (!isRecordId(tourId) || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
    return NextResponse.json({ message: 'Choose a tour and a date.' }, { status: 400 });
  }

  try {
    await dbConnect();

    const tour = await Tour.findOne({ _id: tourId, ...DEFAULT_TENANT_FILTER }).select('title').lean();
    if (!tour) return NextResponse.json({ message: 'Tour not found' }, { status: 404 });

    const bookings = await Booking.find({
      tour: tourId,
      ...DEFAULT_TENANT_FILTER,
      date: { $gte: new Date(`${date}T00:00:00.000Z`), $lte: new Date(`${date}T23:59:59.999Z`) },
      // The guide plans seats and pickups from this list: only people who are travelling.
      status: { $nin: NOT_TRAVELLING },
      duplicateOf: { $exists: false },
    })
      .select('bookingReference bookedForName user time guests adultGuests childGuests infantGuests status paymentStatus customerPhone selectedBookingOption.title pickupLocation pickupAddress hotelPickupDetails hotelPickupLocation.address specialRequests')
      .populate({ path: 'user', model: User, select: 'firstName lastName email phone' })
      .sort({ time: 1, createdAt: 1 })
      .lean() as unknown as ManifestSource[];

    return NextResponse.json({
      tour: { title: tour.title },
      date,
      bookings: bookings.map(toManifestRow),
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Failed to generate manifest:', error);
    return NextResponse.json({ message: 'Failed to generate manifest' }, { status: 500 });
  }
}
