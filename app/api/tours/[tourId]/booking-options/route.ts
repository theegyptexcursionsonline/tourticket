import { isRecordId } from '@/lib/utils/recordId';
import { withAdminAudit } from '@/lib/admin/adminAudit';
import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import Tour from '@/lib/models/Tour';
import { revalidateStorefrontContent } from '@/lib/storefront/revalidateTourStorefront';
import { requireAdminAuth } from '@/lib/auth/adminAuth';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { hasOnlyConfiguredTimeSlots } from '@/lib/pricing/bookingOptionSlots';
import { bookingOptionCapacityError, cleanBookingOptions } from '@/lib/admin/cleanBookingOptions';
import type { IBookingOption } from '@/lib/models/Tour';
import { changeBetween, plain } from '@/lib/i18n/translationSave';
import { rememberChange } from '@/lib/i18n/translationRuns';
import { unpricedOptionsWarning } from '@/lib/admin/unpricedBookingOptions';

async function PUTHandler(
  request: NextRequest,
  { params }: { params: Promise<{ tourId: string }> }
) {
  try {
    const adminAuth = await requireAdminAuth(request, {
      permissions: ['manageTours'],
    });
    if (adminAuth instanceof NextResponse) {
      return adminAuth;
    }

    await dbConnect();
    
    const { index, option } = await request.json();
    const { tourId } = await params;

    if (!isRecordId(tourId)) {
      return NextResponse.json({ error: 'A valid tour ID is required' }, { status: 400 });
    }

    if (!Number.isInteger(index) || index < 0 || !option || typeof option !== 'object') {
      return NextResponse.json({ error: 'Invalid booking option' }, { status: 400 });
    }

    const tour = await Tour.findOne({ _id: tourId, ...DEFAULT_TENANT_FILTER });
    if (!tour) {
      return NextResponse.json({ error: 'Tour not found' }, { status: 404 });
    }

    if (!hasOnlyConfiguredTimeSlots(option.timeSlots, tour.availability?.slots)) {
      return NextResponse.json(
        { error: 'Booking option contains a time slot that is not in tour availability' },
        { status: 400 },
      );
    }

    const [cleanedInput] = cleanBookingOptions([option]);
    if (!cleanedInput || typeof cleanedInput.type !== 'string' || !cleanedInput.type.trim()) {
      return NextResponse.json({ error: 'Invalid booking option' }, { status: 400 });
    }
    const capacityError = bookingOptionCapacityError([cleanedInput]);
    if (capacityError) {
      return NextResponse.json({ error: capacityError }, { status: 400 });
    }
    const cleanedOption = cleanedInput as unknown as IBookingOption;

    const before = plain(tour);

    // Ensure bookingOptions array exists
    if (!tour.bookingOptions) {
      tour.bookingOptions = [];
    }

    // Update or add the option at the specified index
    if (index < tour.bookingOptions.length) {
      tour.bookingOptions[index] = cleanedOption;
    } else {
      tour.bookingOptions.push(cleanedOption);
    }

    await tour.save();
    // This address never translates; the next save of the tour picks it up.
    await rememberChange('tour', tourId, changeBetween('tour', before, tour));
    // Option prices appear on category and destination cards, which are stored
    // for a few minutes; purge them so the saved price shows at once.
    revalidateStorefrontContent();

    return NextResponse.json({ 
      success: true, 
      message: 'Booking option updated successfully',
      bookingOptions: tour.bookingOptions,
      warnings: unpricedOptionsWarning(tour.bookingOptions),
    });

  } catch (error: unknown) {
    console.error('Update booking option error:', error);
    return NextResponse.json(
      { error: 'Failed to update booking option' },
      { status: 500 }
    );
  }
}

export const PUT = withAdminAudit(PUTHandler);
