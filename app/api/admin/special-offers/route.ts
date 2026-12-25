// app/api/admin/special-offers/route.ts
import { withAdminAudit } from '@/lib/admin/adminAudit';
import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import { OWN_OFFER_FILTER, SHARED_OFFER_MESSAGE, VISIBLE_OFFER_FILTER } from '@/lib/offers/offerScope';
import { isRecordId } from '@/lib/utils/recordId';
import SpecialOffer from '@/lib/models/SpecialOffer';
import { verifyAdmin } from '@/lib/auth/verifyAdmin';
import { revalidateStorefrontContent } from '@/lib/storefront/revalidateTourStorefront';

export const dynamic = 'force-dynamic';

/** Missing, another site's, or shared by every site: say which without revealing another site's. */
async function offerNotChanged(id: string) {
  const shared = await SpecialOffer.exists({ _id: id, tenantId: 'all' });
  return shared
    ? NextResponse.json({ success: false, error: SHARED_OFFER_MESSAGE }, { status: 403 })
    : NextResponse.json({ success: false, error: 'Offer not found' }, { status: 404 });
}

// GET - Fetch all special offers
export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (auth instanceof NextResponse) return auth;

  try {
    await dbConnect();

    const { searchParams } = new URL(request.url);
    const isActive = searchParams.get('isActive');
    const type = searchParams.get('type');

    // Build query
    const query: Record<string, unknown> = { ...VISIBLE_OFFER_FILTER };

    if (isActive !== null && isActive !== '') {
      query.isActive = isActive === 'true';
    }

    if (type) {
      query.type = type;
    }

    const offers = await SpecialOffer.find(query)
      .populate('applicableTours', 'title slug bookingOptions')
      .populate('applicableCategories', 'name slug')
      .populate('tourOptionSelections.tourId', 'title slug bookingOptions')
      .sort({ priority: -1, createdAt: -1 })
      .lean();

    // Enhance offers with tour count info
    const enhancedOffers = offers.map(offer => {
      const tourCount = offer.applicableTours?.length || 0;
      const optionSelectionsCount = offer.tourOptionSelections?.length || 0;
      const totalTours = tourCount || optionSelectionsCount;
      const appliesToAllTours = totalTours === 0;

      return {
        ...offer,
        tourCount: totalTours,
        appliesToAllTours,
      };
    });

    return NextResponse.json({
      success: true,
      data: enhancedOffers,
      count: enhancedOffers.length,
    });
  } catch (error) {
    console.error('Error fetching special offers:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch special offers' },
      { status: 500 }
    );
  }
}

// POST - Create new special offer
async function POSTHandler(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (auth instanceof NextResponse) return auth;

  try {
    await dbConnect();

    const body = await request.json();

    const {
      name,
      description,
      type,
      discountValue,
      code,
      minBookingValue,
      maxDiscount,
      minGroupSize,
      // Early bird: minimum days before tour required
      minDaysInAdvance,
      // Last minute: maximum days before tour allowed
      maxDaysBeforeTour,
      startDate,
      endDate,
      travelStartDate,
      travelEndDate,
      bookingWindow,
      applicableTours,
      tourOptionSelections,
      applicableCategories,
      excludedTours,
      usageLimit,
      perUserLimit,
      isActive,
      isFeatured,
      featuredBadgeText,
      priority,
      terms,
    } = body;

    // Validate required fields
    if (!name || !type || discountValue === undefined || !startDate || !endDate) {
      return NextResponse.json(
        { success: false, error: 'Name, type, discount value, and dates are required' },
        { status: 400 }
      );
    }

    // Validate dates
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (end <= start) {
      return NextResponse.json(
        { success: false, error: 'End date must be after start date' },
        { status: 400 }
      );
    }

    // Validate discount value
    if (type === 'percentage' && (discountValue < 0 || discountValue > 100)) {
      return NextResponse.json(
        { success: false, error: 'Percentage discount must be between 0 and 100' },
        { status: 400 }
      );
    }

    // Check for duplicate code
    if (code && code.trim()) {
      const existing = await SpecialOffer.findOne({
        code: code.toUpperCase().trim(),
      });
      if (existing) {
        return NextResponse.json(
          { success: false, error: 'Offer code already exists' },
          { status: 400 }
        );
      }
    }

    // Sanitize tourOptionSelections and applicableTours
    const safeTourOptionSelections = Array.isArray(tourOptionSelections)
      ? tourOptionSelections
          .map((sel) => {
            const tid = sel?.tourId && typeof sel.tourId === 'object' ? sel.tourId._id : sel?.tourId;
            if (!tid) return null;
            return { ...sel, tourId: String(tid) };
          })
          .filter(Boolean)
      : [];
    const safeApplicableTours = Array.isArray(applicableTours)
      ? applicableTours
          .map((t) => {
            if (!t) return null;
            const id = typeof t === 'object' ? (t._id || t) : t;
            return id ? String(id) : null;
          })
          .filter((id: string | null): id is string => !!id && id !== 'null' && id !== 'undefined')
      : [];

    const offer = new SpecialOffer({
      name: name.trim(),
      description: description?.trim(),
      type,
      discountValue,
      code: code?.trim() ? code.toUpperCase().trim() : undefined,
      minBookingValue: minBookingValue || undefined,
      maxDiscount: maxDiscount || undefined,
      minGroupSize: minGroupSize || undefined,
      // Early bird & last minute specific fields
      minDaysInAdvance: type === 'early_bird' ? (minDaysInAdvance || 7) : undefined,
      maxDaysBeforeTour: type === 'last_minute' ? (maxDaysBeforeTour || 2) : undefined,
      startDate: start,
      endDate: end,
      travelStartDate: travelStartDate ? new Date(travelStartDate) : undefined,
      travelEndDate: travelEndDate ? new Date(travelEndDate) : undefined,
      bookingWindow: bookingWindow || undefined,
      applicableTours: safeApplicableTours,
      tourOptionSelections: safeTourOptionSelections,
      applicableCategories: applicableCategories || [],
      excludedTours: excludedTours || [],
      usageLimit: usageLimit || undefined,
      perUserLimit: perUserLimit || 1,
      isActive: isActive !== false,
      isFeatured: isFeatured || false,
      featuredBadgeText: featuredBadgeText || 'Special Offer',
      priority: priority || 0,
      terms: terms || [],
      usedCount: 0,
    });

    await offer.save();
    revalidateStorefrontContent();

    // Populate the response with tour details
    await offer.populate('applicableTours', 'title slug bookingOptions');

    return NextResponse.json({
      success: true,
      data: offer,
      message: 'Offer created successfully',
    }, { status: 201 });
  } catch (error) {
    console.error('Error creating special offer:', error);
    const errorMessage = error instanceof Error ? error.message : 'Failed to create special offer';
    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    );
  }
}

// PUT - Update special offer
async function PUTHandler(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (auth instanceof NextResponse) return auth;

  try {
    await dbConnect();

    const body = await request.json();
    const { _id, tenantId: _site, usedCount: _used, ...updateData } = body;
    void [_site, _used];

    if (!isRecordId(_id)) {
      return NextResponse.json(
        { success: false, error: 'A valid offer ID is required' },
        { status: 400 }
      );
    }

    // Handle date conversions
    if (updateData.startDate) updateData.startDate = new Date(updateData.startDate);
    if (updateData.endDate) updateData.endDate = new Date(updateData.endDate);
    if (updateData.travelStartDate) updateData.travelStartDate = new Date(updateData.travelStartDate);
    if (updateData.travelEndDate) updateData.travelEndDate = new Date(updateData.travelEndDate);
    if (updateData.code) updateData.code = updateData.code.toUpperCase().trim();

    // Sanitize tourOptionSelections — tourId may arrive as a populated object
    if (Array.isArray(updateData.tourOptionSelections)) {
      updateData.tourOptionSelections = updateData.tourOptionSelections
        .map((sel: Record<string, unknown>) => {
          const tourId = sel?.tourId;
          const tid = tourId && typeof tourId === 'object' && '_id' in tourId ? tourId._id : tourId;
          if (!tid) return null;
          return { ...sel, tourId: String(tid) };
        })
        .filter(Boolean);
    }

    // Sanitize applicableTours — may arrive as populated objects or contain null entries
    if (Array.isArray(updateData.applicableTours)) {
      updateData.applicableTours = updateData.applicableTours
        .map((t: unknown) => {
          if (!t) return null;
          const id = typeof t === 'object' && '_id' in t ? t._id : t;
          return id ? String(id) : null;
        })
        .filter((id: string | null): id is string => !!id && id !== 'null' && id !== 'undefined');
    }

    // Validate dates if both provided
    if (updateData.startDate && updateData.endDate && updateData.endDate <= updateData.startDate) {
      return NextResponse.json(
        { success: false, error: 'End date must be after start date' },
        { status: 400 }
      );
    }

    // Validate percentage discount
    if (updateData.type === 'percentage' && updateData.discountValue !== undefined) {
      if (updateData.discountValue < 0 || updateData.discountValue > 100) {
        return NextResponse.json(
          { success: false, error: 'Percentage discount must be between 0 and 100' },
          { status: 400 }
        );
      }
    }

    // Check for duplicate code if updating code
    if (updateData.code) {
      const duplicateCode = await SpecialOffer.findOne({
        _id: { $ne: _id },
        code: updateData.code,
      });
      if (duplicateCode) {
        return NextResponse.json(
          { success: false, error: 'Offer code already exists' },
          { status: 400 }
        );
      }
    }

    const offer = await SpecialOffer.findOneAndUpdate(
      { _id, ...OWN_OFFER_FILTER },
      { $set: updateData },
      { returnDocument: 'after', runValidators: true }
    )
      .populate('applicableTours', 'title slug bookingOptions')
      .populate('tourOptionSelections.tourId', 'title slug bookingOptions');

    if (!offer) {
      return offerNotChanged(_id);
    }

    revalidateStorefrontContent();

    return NextResponse.json({
      success: true,
      data: offer,
      message: 'Offer updated successfully',
    });
  } catch (error) {
    console.error('Error updating special offer:', error);
    const errorMessage = error instanceof Error ? error.message : 'Failed to update special offer';
    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    );
  }
}

// DELETE - Delete special offer
async function DELETEHandler(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (auth instanceof NextResponse) return auth;

  try {
    await dbConnect();

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!isRecordId(id)) {
      return NextResponse.json(
        { success: false, error: 'A valid offer ID is required' },
        { status: 400 }
      );
    }

    const offer = await SpecialOffer.findOneAndDelete({ _id: id, ...OWN_OFFER_FILTER });

    if (!offer) {
      return offerNotChanged(id);
    }

    revalidateStorefrontContent();

    return NextResponse.json({
      success: true,
      message: 'Offer deleted successfully',
    });
  } catch (error) {
    console.error('Error deleting special offer:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete special offer' },
      { status: 500 }
    );
  }
}

export const POST = withAdminAudit(POSTHandler);
export const PUT = withAdminAudit(PUTHandler);
export const DELETE = withAdminAudit(DELETEHandler);
