// app/api/admin/reviews/[id]/route.ts
import { withAdminAudit } from '@/lib/admin/adminAudit';
import { syncTourReviewStatsSafely } from '@/lib/reviews/tourReviewStats';
import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import Review from '@/lib/models/Review';
import { verifyAdmin } from '@/lib/auth/verifyAdmin';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { revalidateStorefrontContent } from '@/lib/storefront/revalidateTourStorefront';

// --- PATCH: Update a specific review (e.g., approve it) ---
async function PATCHHandler(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Verify admin authentication
  const auth = await verifyAdmin(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  await dbConnect();

  try {
    const body = await request.json();
    const { verified } = body; // Expecting { verified: true }

    const updatedReview = await Review.findOneAndUpdate(
      { _id: id, ...DEFAULT_TENANT_FILTER },
      { verified },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updatedReview) {
      return NextResponse.json({ message: 'Review not found' }, { status: 404 });
    }

    // Approving or hiding a review changes what the trip may show.
    await syncTourReviewStatsSafely(updatedReview.tour);
    revalidateStorefrontContent();

    return NextResponse.json(updatedReview);
  } catch (error) {
    return NextResponse.json({ message: 'Failed to update review', error: (error as Error).message }, { status: 500 });
  }
}

// --- DELETE: Remove a specific review ---
async function DELETEHandler(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Verify admin authentication
  const auth = await verifyAdmin(request);
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  await dbConnect();

  try {
    const deletedReview = await Review.findOneAndDelete({ _id: id, ...DEFAULT_TENANT_FILTER });

    if (!deletedReview) {
      return NextResponse.json({ message: 'Review not found' }, { status: 404 });
    }

    await syncTourReviewStatsSafely(deletedReview.tour);
    revalidateStorefrontContent();

    return NextResponse.json({ message: 'Review deleted successfully' });
  } catch (error) {
    return NextResponse.json({ message: 'Failed to delete review', error: (error as Error).message }, { status: 500 });
  }
}

export const PATCH = withAdminAudit(PATCHHandler);
export const DELETE = withAdminAudit(DELETEHandler);
