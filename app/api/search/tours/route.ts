import { NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import Tour, { type ITour } from '@/lib/models/Tour';
import mongoose, { type QueryFilter } from 'mongoose';
import Fuse from 'fuse.js';
import { durationValuesMatchingBuckets, parseDurationBuckets } from '@/lib/tours/durationFilter';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { PUBLIC_CONTENT_FILTER } from '@/lib/content/publicContentFilter';
import { listingFromPrice } from '@/lib/pricing/effectivePrice';

// What a result card shows, plus what its price needs (listingFromPrice). Whole
// tour records, every translation included, made each answer 0.3-1.4 MB and were
// most of the wait; staff fields on them were never meant to be public.
const CARD_FIELDS = [
    'title', 'slug', 'urlType', 'parentPage', 'image', 'location', 'duration', 'tags', 'featured',
    'rating', 'reviewCount', 'bookings', 'price', 'discountPrice', 'originalPrice', 'discountPercent',
    'pricingSummary', 'bookingOptions.price', 'bookingOptions.type', 'bookingOptions.applyTourDiscount',
    'bookingOptions.timeSlots.price', 'category', 'destination',
].join(' ');

// Fuse.js configuration for fuzzy search fallback
const fuseOptions = {
    keys: [
        { name: 'title', weight: 0.4 },
        { name: 'location', weight: 0.3 },
        { name: 'tags', weight: 0.2 },
        { name: 'description', weight: 0.1 }
    ],
    threshold: 0.4, // Lower = more strict, Higher = more fuzzy
    includeScore: true,
    minMatchCharLength: 2,
    ignoreLocation: true
};

async function performTextSearch(searchQuery: string, additionalFilters: QueryFilter<ITour> = {}) {
    try {
        // Try MongoDB text search first
        const textSearchResults = await Tour.find({
            $text: { $search: searchQuery },
            ...additionalFilters
        })
        .select(CARD_FIELDS)
        .select({ score: { $meta: "textScore" } })
        // `_id` settles equal scores, so the same search lists tours in the same order.
        .sort({ score: { $meta: "textScore" }, rating: -1, _id: 1 })
        .populate('category', 'name')
        .populate('destination', 'name slug')
        .limit(50)
        .lean();

        if (textSearchResults.length > 0) {
            console.log(`Text search found ${textSearchResults.length} results for: ${searchQuery}`);
            return textSearchResults;
        }

        // Fallback to regex search if text search returns no results
        console.log(`Text search found no results, trying regex search for: ${searchQuery}`);
        
        const keywords = searchQuery.toLowerCase().split(/\s+/).filter(word => word.length > 1);
        const regexConditions = keywords.map(keyword => ({
            $or: [
                { title: { $regex: keyword, $options: 'i' } },
                { description: { $regex: keyword, $options: 'i' } },
                { location: { $regex: keyword, $options: 'i' } },
                { tags: { $regex: keyword, $options: 'i' } }
            ]
        }));

        const regexResults = await Tour.find({
            $and: [
                { $or: regexConditions },
                additionalFilters
            ]
        })
        .select(CARD_FIELDS)
        .populate('category', 'name')
        .populate('destination', 'name slug')
        .sort({ rating: -1, bookings: -1, _id: 1 })
        .limit(50)
        .lean();

        if (regexResults.length > 0) {
            console.log(`Regex search found ${regexResults.length} results for: ${searchQuery}`);
            return regexResults;
        }

        // Last resort: fuzzy search with Fuse.js
        console.log(`Regex search found no results, trying fuzzy search for: ${searchQuery}`);
        
        const allTours = await Tour.find(additionalFilters)
            .select(`${CARD_FIELDS} description`)
            .populate('category', 'name')
            .populate('destination', 'name slug')
            .lean();

        if (allTours.length === 0) {
            return [];
        }

        const fuse = new Fuse(allTours, fuseOptions);
        const fuzzyResults = fuse.search(searchQuery);
        
        console.log(`Fuzzy search found ${fuzzyResults.length} results for: ${searchQuery}`);
        
        return fuzzyResults.slice(0, 20).map(({ item }) => {
            const { description: _matchedOnly, ...card } = item;
            return card;
        });

    } catch (error) {
        console.error('Search error:', error);
        throw error;
    }
}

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

        // Categories Filter
        const categories = searchParams.get('categories');
        if (categories) {
            try {
                additionalFilters.category = {
                    $in: categories.split(',').map(id => new mongoose.Types.ObjectId(id))
                };
            } catch (error) {
                console.warn("Invalid category ID format", error);
            }
        }

        // Destinations Filter
        const destinations = searchParams.get('destinations');
        if (destinations) {
            try {
                additionalFilters.destination = {
                    $in: destinations.split(',').map(id => new mongoose.Types.ObjectId(id))
                };
            } catch (error) {
                console.warn("Invalid destination ID format", error);
            }
        }

        // Price Filter — use $and to avoid overwriting the tenant $or filter
        const minPrice = searchParams.get('minPrice');
        const maxPrice = searchParams.get('maxPrice');
        if (minPrice || maxPrice) {
            const priceQuery: { $gte?: number; $lte?: number } = {};
            if (minPrice) priceQuery.$gte = Number(minPrice);
            if (maxPrice) priceQuery.$lte = Number(maxPrice);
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
                additionalFilters.rating = { $gte: Math.min(...ratingValues) };
            }
        }

        // Get search query
        const searchQuery = searchParams.get('q');
        let tours = [];

        if (searchQuery && searchQuery.trim()) {
            // Perform text search
            tours = await performTextSearch(searchQuery.trim(), additionalFilters);
        } else {
            // No search query, just apply filters and show all published tours
            let sortOption: Record<string, 1 | -1> = { featured: -1, bookings: -1, rating: -1 }; // Featured first, then popular
            const sortBy = searchParams.get('sortBy');
            
            if (sortBy === 'price-asc') {
                sortOption = { 'pricingSummary.fromPrice': 1, discountPrice: 1 };
            } else if (sortBy === 'price-desc') {
                sortOption = { 'pricingSummary.fromPrice': -1, discountPrice: -1 };
            } else if (sortBy === 'rating') {
                sortOption = { rating: -1, bookings: -1 };
            }

            tours = await Tour.find(additionalFilters)
                .select(CARD_FIELDS)
                .populate('category', 'name')
                .populate('destination', 'name slug')
                .sort({ ...sortOption, _id: 1 })
                .limit(100) // Show up to 100 tours (increased from 50)
                .lean();
        }

        // Apply sorting if specified and we have search results
        const sortBy = searchParams.get('sortBy');
        if (tours.length > 0 && sortBy && searchQuery) {
            if (sortBy === 'price-asc') {
                tours.sort((a, b) => (listingFromPrice(a) ?? Number.POSITIVE_INFINITY) - (listingFromPrice(b) ?? Number.POSITIVE_INFINITY));
            } else if (sortBy === 'price-desc') {
                tours.sort((a, b) => (listingFromPrice(b) ?? -1) - (listingFromPrice(a) ?? -1));
            } else if (sortBy === 'rating') {
                tours.sort((a, b) => (b.rating || 0) - (a.rating || 0));
            }
        }

        console.log(`Final result count: ${tours.length}`);
        return NextResponse.json(tours);

    } catch (error) {
        console.error('Error fetching tours:', error);
        const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
        return NextResponse.json({ 
            message: 'Internal Server Error', 
            error: errorMessage,
            tours: [] // Return empty array as fallback
        }, { status: 500 });
    }
}
