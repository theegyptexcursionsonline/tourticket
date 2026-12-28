// components/reviews/ReviewForm.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Star, Loader2, User, Edit2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Link } from '@/i18n/routing';
import { useLocale, useTranslations } from 'next-intl';
import Image from 'next/image';
import type { Review } from '@/types';
import { getErrorMessage } from '../componentTypes';

interface ReviewFormProps {
  tourId: string;
  onReviewSubmitted: (newReview: Review & Record<string, unknown>) => void;
  onBookNow?: () => void;
}

const ReviewForm: React.FC<ReviewFormProps> = ({ tourId, onReviewSubmitted, onBookNow }) => {
  const t = useTranslations('reviewsForm');
  const locale = useLocale();
  const { user, isAuthenticated, token, isLoading } = useAuth();
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState('');
  const [title, setTitle] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasExistingReview, setHasExistingReview] = useState<Review | null>(null);
  const [canReview, setCanReview] = useState(false);
  const [eligibilityReason, setEligibilityReason] = useState<string | null>(null);
  const [notChecked, setNotChecked] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [isCheckingExisting, setIsCheckingExisting] = useState(false);

  // Check if user has already reviewed this tour
  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const checkExistingReview = async () => {
      if (!isAuthenticated || !user || !token) {
        if (isMounted) {
          setHasExistingReview(null);
          setCanReview(false);
          setEligibilityReason('verified_booking_required');
          setIsCheckingExisting(false);
        }
        return;
      }

      if (isMounted) {
        setIsCheckingExisting(true);
      }

      timeoutId = setTimeout(() => {
        controller.abort();
      }, 8000);

      try {
        const response = await fetch(`/api/tours/${tourId}/reviews/check`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
          signal: controller.signal,
        });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (isMounted) {
          setNotChecked(false);
          setHasExistingReview(data.hasReview ? data.review : null);
          setCanReview(Boolean(data.canReview));
          setEligibilityReason(data.reason || null);
        }
      } catch (error) {
        if (isMounted) setNotChecked(true);
        if ((error as Error)?.name !== 'AbortError') {
          console.error('Error checking existing review:', error);
        }
      } finally {
        if (timeoutId) {
          clearTimeout(timeoutId);
        }

        if (isMounted) {
          setIsCheckingExisting(false);
        }
      }
    };

    checkExistingReview();

    return () => {
      isMounted = false;
      controller.abort();
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    };
  }, [isAuthenticated, user, token, tourId, attempt]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Validation
    if (rating === 0) {
      toast.error(t('errors.selectRating'));
      return;
    }

    // Comment is optional, but if provided, must be at least 10 characters
    if (comment.trim() && comment.trim().length < 10) {
      toast.error(t('errors.commentMinLength'));
      return;
    }

    if (!token) {
      toast.error(t('errors.auth'));
      return;
    }

    if (!canReview) {
      toast.error('Only customers with a completed booking can leave a review.');
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch(`/api/tours/${tourId}/reviews`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ 
          rating, 
          comment: comment.trim(),
          title: title.trim() || t('defaults.title')
        }),
      });

      let data;
      try {
        const responseText = await response.text();
        if (!responseText) {
          throw new Error(t('errors.emptyResponse'));
        }
        data = JSON.parse(responseText);
      } catch (parseError) {
        console.error('Failed to parse response:', parseError);
        throw new Error(t('errors.invalidServerResponse'));
      }

      if (!response.ok) {
        if (response.status === 409) {
          // User already has a review - this shouldn't happen with our check, but just in case
          setIsCheckingExisting(true);
          // Re-check for existing review
          const checkResponse = await fetch(`/api/tours/${tourId}/reviews/check`, {
            headers: { 'Authorization': `Bearer ${token}` },
          });
          if (checkResponse.ok) {
            const checkData = await checkResponse.json();
            if (checkData.hasReview) {
              setHasExistingReview(checkData.review);
            }
          }
          setIsCheckingExisting(false);
          throw new Error(t('errors.alreadyReviewed'));
        } else if (response.status === 401) {
          throw new Error(t('errors.loginRequired'));
        } else if (response.status === 404) {
          throw new Error(t('errors.tourNotFound'));
        } else {
          throw new Error(data?.error || t('errors.serverWithStatus', { status: response.status }));
        }
      }

      if (data.success) {
        toast.success(data.message || t('success.submitted'));
        
        if (data.data) {
          onReviewSubmitted(data.data as Review & Record<string, unknown>);
        }
        
        // Reset form
        setRating(0);
        setHoverRating(0);
        setComment('');
        setTitle('');
      } else {
        throw new Error(data.error || t('errors.submitFailed'));
      }

    } catch (error: unknown) {
      console.error('Review submission error:', error);
      toast.error(getErrorMessage(error, t('errors.unexpected')));
    } finally {
      setIsSubmitting(false);
    }
  };

  // While checking for existing review or auth state
  if (isLoading || isCheckingExisting) {
    return (
      <div className="mt-8 p-6 bg-white rounded-2xl shadow-lg border border-gray-100">
        <div className="animate-pulse">
          <div className="h-6 bg-gray-200 rounded w-1/3 mb-4"></div>
          <div className="space-y-4">
            <div className="h-4 bg-gray-200 rounded w-1/4"></div>
            <div className="flex space-x-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-8 w-8 bg-gray-200 rounded"></div>
              ))}
            </div>
            <div className="h-4 bg-gray-200 rounded w-1/4"></div>
            <div className="h-24 bg-gray-200 rounded"></div>
            <div className="h-12 bg-gray-200 rounded"></div>
          </div>
        </div>
      </div>
    );
  }

  // If user already has a review, show a message pointing to the existing review
  if (hasExistingReview) {
    return (
      <div className="mt-8 p-6 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-2xl border border-blue-200">
        <div className="text-center">
          <div className="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <Edit2 className="w-8 h-8 text-blue-600" />
          </div>
          <h3 className="text-xl font-semibold text-gray-800 mb-2">{t('existing.title')}</h3>
          <p className="text-gray-600 mb-4">
            {t('existing.subtitle', {
              date: new Date(hasExistingReview.createdAt || 0).toLocaleDateString(locale),
            })}
          </p>
          <div className="bg-white p-4 rounded-lg border border-blue-200 mb-4">
            <div className="flex items-center gap-1 justify-center mb-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  className={`h-5 w-5 ${
                    star <= hasExistingReview.rating ? 'text-yellow-400 fill-current' : 'text-gray-300'
                  }`}
                />
              ))}
              <span className="ml-2 font-semibold text-gray-700">
                {t('existing.ratingOutOfFive', { rating: hasExistingReview.rating })}
              </span>
            </div>
            {hasExistingReview.title && (
              <h4 className="font-semibold text-gray-800 mb-1">{hasExistingReview.title}</h4>
            )}
            <p className="text-sm text-gray-700 italic">&quot;{hasExistingReview.comment}&quot;</p>
          </div>
          <div className="flex items-center justify-center gap-2 text-blue-600">
            <Edit2 size={16} />
            <p className="text-sm font-medium">
              {t('existing.editHint')}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // If not authenticated, explain the verified-review policy
  if (!isAuthenticated) {
    return (
      <div className="mt-8 p-6 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-2xl border border-blue-200">
        <div className="text-center">
          <div className="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <User className="w-8 h-8 text-blue-600" />
          </div>
          <h3 className="text-xl font-semibold text-gray-800 mb-2">{t('guest.title')}</h3>
          <p className="text-gray-600">
            {t('guest.eligibilityNote')}
          </p>
          {onBookNow && (
            <div className="mt-6 flex flex-col items-center gap-3">
              <button
                type="button"
                onClick={onBookNow}
                className="inline-flex items-center justify-center rounded-full bg-red-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-red-700"
              >
                {t('guest.bookNow')}
              </button>
              <p className="text-sm text-blue-700 max-w-md">
                {t('guest.bookNowHint')}
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (notChecked) {
    return (
      <div role="alert" className="mt-8 rounded-2xl border border-gray-200 bg-white p-6 text-center">
        <p className="text-gray-700">{t('notChecked')}</p>
        <button
          type="button"
          onClick={() => setAttempt((count) => count + 1)}
          className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full border border-gray-300 px-6 text-sm font-semibold text-gray-800 hover:bg-gray-50"
        >
          {t('tryAgain')}
        </button>
      </div>
    );
  }

  if (!canReview) {
    return (
      <div className="mt-8 p-6 bg-gradient-to-r from-amber-50 to-orange-50 rounded-2xl border border-amber-200">
        <div className="text-center">
          <div className="w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <Edit2 className="w-8 h-8 text-amber-600" />
          </div>
          <h3 className="text-xl font-semibold text-gray-800 mb-2">{t('form.title')}</h3>
          <p className="text-gray-600">
            Only customers with a completed booking can leave a review. Once you finish this tour, we&apos;ll send your review link by email.
          </p>
          {onBookNow && (
            <div className="mt-6 flex flex-col items-center gap-3">
              <button
                type="button"
                onClick={onBookNow}
                className="inline-flex items-center justify-center rounded-full bg-red-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-red-700"
              >
                {t('guest.bookNow')}
              </button>
              <p className="text-sm text-amber-700 max-w-md">
                {t('guest.completeTourHint')}
              </p>
            </div>
          )}
          {eligibilityReason && (
            <p className="mt-3 text-xs text-amber-700 uppercase tracking-wide">
              {eligibilityReason.replaceAll('_', ' ')}
            </p>
          )}
        </div>
      </div>
    );
  }

  // Show the review form for new reviews
  return (
    <div className="mt-8 p-6 bg-white rounded-2xl shadow-lg border border-gray-100">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 rounded-full overflow-hidden bg-gray-100 flex items-center justify-center">
          {user?.picture ? (
            <Image
              src={user.picture} 
              alt={user.name || t('userFallback')} 
              width={40}
              height={40}
              unoptimized
              className="w-full h-full object-cover"
            />
          ) : (
            <User className="w-6 h-6 text-gray-400" />
          )}
        </div>
        <div>
          <h3 className="text-xl font-bold text-gray-800">{t('form.title')}</h3>
          <p className="text-sm text-gray-500">
            {t('form.writingAs', { name: user?.name || `${user?.firstName} ${user?.lastName}` })}
          </p>
        </div>
      </div>

      <form method="post" onSubmit={handleSubmit} className="space-y-6">
        {/* Rating Section */}
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-3">
            {t('form.ratingLabel')}
          </label>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                className={`p-1 transition-all duration-200 ${
                  (hoverRating || rating) >= star 
                    ? 'text-yellow-400 scale-110' 
                    : 'text-gray-300 hover:text-yellow-300'
                }`}
                onMouseEnter={() => setHoverRating(star)}
                onMouseLeave={() => setHoverRating(0)}
                onClick={() => setRating(star)}
                disabled={isSubmitting}
              >
                <Star
                  className={`h-8 w-8 transition-all ${
                    (hoverRating || rating) >= star ? 'fill-current' : ''
                  }`}
                />
              </button>
            ))}
            {rating > 0 && (
              <span className="ml-3 text-sm font-medium text-gray-600">
                {rating === 1 && t('ratingLabels.poor')}
                {rating === 2 && t('ratingLabels.fair')}
                {rating === 3 && t('ratingLabels.good')}
                {rating === 4 && t('ratingLabels.veryGood')}
                {rating === 5 && t('ratingLabels.excellent')}
              </span>
            )}
          </div>
        </div>

        {/* Title Section */}
        <div>
          <label htmlFor="title" className="block text-sm font-semibold text-gray-700 mb-2">
            {t('form.reviewTitleLabel')}
          </label>
          <input
            type="text"
            id="title"
            name="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="block w-full px-4 py-3 border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
            placeholder={t('form.reviewTitlePlaceholder')}
            maxLength={100}
            disabled={isSubmitting}
          />
          <p className="mt-1 text-xs text-gray-500">
            {t('form.characters', { count: title.length, max: 100 })}
          </p>
        </div>

        {/* Comment Section */}
        <div>
          <label htmlFor="comment" className="block text-sm font-semibold text-gray-700 mb-2">
            {t('form.reviewCommentLabel')}
          </label>
          <textarea
            id="comment"
            name="comment"
            rows={4}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            className="block w-full px-4 py-3 border border-gray-300 rounded-lg shadow-sm placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors resize-none"
            placeholder={t('form.reviewCommentPlaceholder')}
            maxLength={1000}
            disabled={isSubmitting}
          />
          <div className="mt-1 flex justify-between items-center">
            <p className="text-xs text-gray-500">{t('form.commentHint')}</p>
            <p className="text-xs text-gray-500">{t('form.characters', { count: comment.length, max: 1000 })}</p>
          </div>
        </div>

        {/* Submit Button */}
        <div>
          <button
            type="submit"
            disabled={isSubmitting || rating === 0 || (comment.trim().length > 0 && comment.trim().length < 10)}
            className="w-full flex items-center justify-center px-6 py-3 border border-transparent text-base font-medium rounded-lg shadow-sm text-white bg-red-600 hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                {t('form.submitting')}
              </>
            ) : (
              t('form.submit')
            )}
          </button>
        </div>

        {/* Terms Notice */}
        <div className="text-center">
          <p className="text-xs text-gray-500">
            {t('form.legalPrefix')}{' '}
            <Link href="/terms" className="text-blue-600 hover:underline">
              {t('form.terms')}
            </Link>{' '}
            {t('form.and')}{' '}
            <Link href="/privacy" className="text-blue-600 hover:underline">
              {t('form.privacy')}
            </Link>
          </p>
        </div>
      </form>
    </div>
  );
};

export default ReviewForm;
