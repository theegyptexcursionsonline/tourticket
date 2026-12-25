import { isRecordId } from '@/lib/utils/recordId';
import dbConnect from '@/lib/dbConnect';
import { PUBLIC_REVIEW_FIELDS, PUBLIC_REVIEW_FILTER, toPublicReview } from '@/lib/reviews/publicReviews';
import Review from '@/lib/models/Review';
import { NextResponse } from 'next/server';

// Reviews must be created through /api/tours/[tourId]/reviews, which verifies
// the customer and an eligible completed booking.
export async function POST() {
  return NextResponse.json(
    { success: false, error: 'Use the verified tour review endpoint.' },
    { status: 405, headers: { Allow: 'GET' } },
  );
}

// GET reviews for a specific tour
export async function GET(request: Request) {
  await dbConnect();
  const { searchParams } = new URL(request.url);
  const tourId = searchParams.get('tourId');
  if (!isRecordId(tourId)) {
    return NextResponse.json({ success: false, message: 'A valid tour ID is required' }, { status: 400 });
  }
  try {
    const reviews = await Review.find({ tour: tourId, ...PUBLIC_REVIEW_FILTER })
      .select(PUBLIC_REVIEW_FIELDS)
      .sort({ createdAt: -1 })
      .lean();
    return NextResponse.json({ success: true, data: reviews.map(toPublicReview) });
    } catch {
    return NextResponse.json({ success: false, error: 'Failed to fetch reviews' }, { status: 500 });
  }
}
