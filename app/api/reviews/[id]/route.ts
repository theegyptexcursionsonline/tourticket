import { isRecordId } from '@/lib/utils/recordId';
import dbConnect from '@/lib/dbConnect';
import { syncTourReviewStatsSafely } from '@/lib/reviews/tourReviewStats';
import { PUBLIC_REVIEW_FIELDS, PUBLIC_REVIEW_FILTER, toPublicReview } from '@/lib/reviews/publicReviews';
import { publicReviewerName } from '@/lib/reviews/publicReviews';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import Review from '@/lib/models/Review';
import { NextResponse, NextRequest } from 'next/server';
import { authenticateCustomerSession } from '@/lib/auth/customerSession';
import type { IReview } from '@/lib/models/Review';

interface PopulatedReviewUser {
  _id: unknown;
  firstName?: string;
  lastName?: string;
  name?: string;
  picture?: string;
}

type PopulatedReview = Omit<IReview, 'user'> & { user: PopulatedReviewUser };

interface Params {
  id: string;
}

// GET a single review by ID
export async function GET(request: Request, { params }: { params: Promise<Params> }) {
  await dbConnect();
  try {
    const { id } = await params;
    
    if (!isRecordId(id)) {
      return NextResponse.json({ success: false, message: 'A valid review ID is required' }, { status: 400 });
    }

    const review = await Review.findOne({ _id: id, ...PUBLIC_REVIEW_FILTER })
      .select(PUBLIC_REVIEW_FIELDS)
      .lean();
    if (!review) {
      return NextResponse.json({ success: false, message: 'Review not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: toPublicReview(review) });
    } catch {
    return NextResponse.json({ success: false, error: 'Failed to fetch review' }, { status: 500 });
  }
}

// PUT (update) a review - only by review owner
export async function PUT(request: NextRequest, { params }: { params: Promise<Params> }) {
  await dbConnect();

  try {
    const { id } = await params;
    const authentication = await authenticateCustomerSession(request);
    if (!authentication.success) {
      return NextResponse.json({ error: authentication.error }, { status: authentication.statusCode });
    }
    const userId = String(authentication.user._id);

    const body = await request.json();
    const { rating, comment, title } = body;

    if (!rating || !comment?.trim()) {
      return NextResponse.json({ error: 'Rating and comment are required' }, { status: 400 });
    }

    // Find the review and check ownership
    if (!isRecordId(id)) {
      return NextResponse.json({ error: 'A valid review ID is required' }, { status: 400 });
    }

    const review = await Review.findOne({ _id: id, ...DEFAULT_TENANT_FILTER });
    if (!review) {
      return NextResponse.json({ error: 'Review not found' }, { status: 404 });
    }

    // Check if user owns this review (using 'user' field now)
    if (review.user.toString() !== userId) {
      return NextResponse.json({ error: 'Not authorized to edit this review' }, { status: 403 });
    }

    // Update the review
    const updatedReview = await Review.findByIdAndUpdate(
      id,
      {
        rating,
        comment: comment.trim(),
        title: title?.trim() || review.title,
        userName: review.userName, // Keep existing userName
        userEmail: review.userEmail // Keep existing userEmail
      },
      { returnDocument: 'after', runValidators: true }
    ).populate('user', 'firstName lastName name picture') as unknown as PopulatedReview | null;

    if (!updatedReview) {
      return NextResponse.json({ error: 'Review not found' }, { status: 404 });
    }
    await syncTourReviewStatsSafely(review.tour);

    // Transform the response to match what the frontend expects
    const transformedReview = {
      _id: updatedReview._id,
      rating: updatedReview.rating,
      title: updatedReview.title,
      comment: updatedReview.comment,
      createdAt: updatedReview.createdAt,
      user: {
        _id: updatedReview.user._id,
        name: publicReviewerName(updatedReview.userName),
        picture: updatedReview.user.picture
      }
    };

    return NextResponse.json({ success: true, data: transformedReview });
  } catch (error) {
    console.error('Update review error:', error);
    return NextResponse.json({ error: 'Failed to update review' }, { status: 500 });
  }
}

// DELETE a review - only by review owner
export async function DELETE(request: NextRequest, { params }: { params: Promise<Params> }) {
  await dbConnect();

  try {
    const { id } = await params;
    const authentication = await authenticateCustomerSession(request);
    if (!authentication.success) {
      return NextResponse.json({ error: authentication.error }, { status: authentication.statusCode });
    }
    const userId = String(authentication.user._id);

    // Find the review and check ownership
    if (!isRecordId(id)) {
      return NextResponse.json({ error: 'A valid review ID is required' }, { status: 400 });
    }

    const review = await Review.findOne({ _id: id, ...DEFAULT_TENANT_FILTER });
    if (!review) {
      return NextResponse.json({ error: 'Review not found' }, { status: 404 });
    }

    // Check if user owns this review (using 'user' field now)
    if (review.user.toString() !== userId) {
      return NextResponse.json({ error: 'Not authorized to delete this review' }, { status: 403 });
    }

    // Delete the review
    await Review.deleteOne({ _id: id });
    await syncTourReviewStatsSafely(review.tour);
    
    return NextResponse.json({ success: true, message: 'Review deleted successfully' });
  } catch (error) {
    console.error('Delete review error:', error);
    return NextResponse.json({ error: 'Failed to delete review' }, { status: 500 });
  }
}
