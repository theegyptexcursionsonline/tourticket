import { NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import Tour, { type ITour } from '@/lib/models/Tour';
import mongoose, { type QueryFilter } from 'mongoose';
import { durationValuesMatchingBuckets, parseDurationBuckets } from '@/lib/tours/durationFilter';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { PUBLIC_CONTENT_FILTER } from '@/lib/content/publicContentFilter';
import { isRecordId } from '@/lib/utils/recordId';
import { searchLocale, searchPaging, searchTourCards } from '@/lib/search/tourSearch';

/** The record ids of a comma-separated filter; anything malformed is ignored. */
const recordIds = (value: string | null) =>
    (value ?? '').split(',').map((id) => id.trim()).filter(isRecordId).map((id) => new mongoose.Types.ObjectId(id));

const priceBound = (value: string | null) => {
    const amount = Number(value);
    return value?.trim() && Number.isFinite(amount) && amount >= 0 ? amount : null;
};

export async function GET(request: Request) {
    try {
        await dbConnect();
        const { searchParams } = new URL(request.url);

        // Build additional filters - ALWAYS filter for published tours only
        // Exclude German/other tenant tours — only show default tenant content
        const additionalFilters: QueryFilter<ITour> = {
            ...DEFAULT_TENANT_FILTER,
            ...PUBLIC_CONTENT_FILTER,
        };

        const categories = recordIds(searchParams.get('categories'));
        if (categories.length) additionalFilters.category = { $in: categories };
        const destinations = recordIds(searchParams.get('destinations'));
        if (destinations.length) additionalFilters.destination = { $in: destinations };

        // Price Filter — use $and to avoid overwriting the tenant $or filter
        const minPrice = priceBound(searchParams.get('minPrice'));
        const maxPrice = priceBound(searchParams.get('maxPrice'));
        if (minPrice !== null || maxPrice !== null) {
            const priceQuery: { $gte?: number; $lte?: number } = {};
            if (minPrice !== null) priceQuery.$gte = minPrice;
            if (maxPrice !== null) priceQuery.$lte = maxPrice;
            if (!additionalFilters.$and) additionalFilters.$and = [];
            // Filter on the price the card shows (the server summary,
            // customerFromPrice); the stored base only for a tour without one.
            additionalFilters.$and.push({
                $or: [
                    { 'pricingSummary.fromPrice': priceQuery },
                    { 'pricingSummary.fromPrice': { $exists: false }, discountPrice: priceQuery },
                ]
            });
        }

        // Duration Filter
        //
        // `duration` is free text ("4 hours", "2 - 5 hours", "2 days"), so it
        // cannot be range-matched in the query. The catalogue's distinct values
        // are read once, parsed into hours, and the ones the chosen buckets
        // cover are matched exactly. A value carrying no figure at all
        // ("Variable") matches no bucket rather than being guessed into one.
        const durations = searchParams.get('durations');
        if (durations) {
            const buckets = parseDurationBuckets(durations);
            if (buckets.length > 0) {
                const knownDurations = await Tour.distinct('duration', {
                    ...DEFAULT_TENANT_FILTER,
                    ...PUBLIC_CONTENT_FILTER,
                });
                const matching = durationValuesMatchingBuckets(knownDurations, buckets);
                // No stored duration fits the request — say so with an empty
                // result rather than dropping the filter and answering a
                // different question than the customer asked.
                additionalFilters.duration = { $in: matching };
            }
        }

        // Ratings Filter
        const ratings = searchParams.get('ratings');
        if (ratings) {
            const ratingValues = ratings.split(',').map(Number).filter(n => !isNaN(n) && n > 0);
            if (ratingValues.length > 0) {
                // A score counts only when real reviews back it, as on the card.
                additionalFilters.rating = { $gte: Math.min(...ratingValues) };
                additionalFilters.reviewCount = { $gte: 1 };
            }
        }

        const { paged, page, limit } = searchPaging(searchParams);
        const { tours, total } = await searchTourCards({
            query: searchParams.get('q') ?? '',
            filters: additionalFilters,
            sortBy: searchParams.get('sortBy'),
            locale: searchLocale(searchParams.get('locale')),
            page,
            limit,
        });

        // A caller that asks for a page is told how many there are; one that
        // does not keeps the plain list it has always been sent.
        if (!paged) return NextResponse.json(tours);
        return NextResponse.json({
            tours,
            pagination: { page, limit, total, totalPages: Math.ceil(total / limit), hasMore: page * limit < total },
        });

    } catch (error) {
        console.error('Error fetching tours:', error);
        return NextResponse.json({ 
            message: 'Internal Server Error',
            tours: [] // Return empty array as fallback
        }, { status: 500 });
    }
}
