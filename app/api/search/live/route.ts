import dbConnect from '@/lib/dbConnect';
import Tour, { type ITour } from '@/lib/models/Tour';
import { NextRequest, NextResponse } from 'next/server';
import mongoose, { type QueryFilter } from 'mongoose';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { rankLiveSearchResults } from '@/lib/search/liveSearchRanking';
import { CUSTOMER_PRICE_FIELDS, withCustomerPrice, type CustomerPricedTour } from '@/lib/pricing/effectivePrice';
import { PUBLIC_CONTENT_FILTER, publicKinds, publicPlace } from '@/lib/content/publicContentFilter';

/** What a search result shows; a whole tour record is thirty times larger and holds internal fields. */
const RESULT_FIELDS = 'title slug urlType parentPage image rating reviews reviewCount destination location tags duration tenantId';
const QUERY_FIELDS = `${RESULT_FIELDS} ${CUSTOMER_PRICE_FIELDS}`;

// Helper function for flexible live search
function createLiveSearchConditions(searchQuery: string) {
    if (!searchQuery) return null;
    
    const keywords = searchQuery
        .toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter(word => word.length > 1); // More lenient for live search
    
    if (keywords.length === 0) return null;
    
    // For live search, we want broader matches
    const conditions = keywords.map(keyword => ({
        $or: [
            { title: { $regex: keyword, $options: 'i' } },
            { location: { $regex: keyword, $options: 'i' } },
            { tags: { $regex: keyword, $options: 'i' } }
        ]
    }));
    
    return { $or: conditions };
}

export async function GET(req: NextRequest) {
    await dbConnect();

    try {
        const { searchParams } = new URL(req.url);
        const searchQuery = searchParams.get('q');

        // Only show tours from the default tenant (exclude German/other tenant tours)
        if (!searchQuery) {
            // Return tours based on filters when no search query
            const query: QueryFilter<ITour> = { ...DEFAULT_TENANT_FILTER, ...PUBLIC_CONTENT_FILTER };

            const categories = searchParams.get('categories');
            if (categories) {
                try {
                    query.category = { $in: categories.split(',').map(id => new mongoose.Types.ObjectId(id)) };
                } catch (error) {
                    console.warn("Invalid category ID format", error);
                }
            }

            const destinations = searchParams.get('destinations');
            if (destinations) {
                try {
                    query.destination = { $in: destinations.split(',').map(id => new mongoose.Types.ObjectId(id)) };
                } catch (error) {
                    console.warn("Invalid destination ID format", error);
                }
            }

            const minPrice = searchParams.get('minPrice');
            const maxPrice = searchParams.get('maxPrice');
            if (minPrice || maxPrice) {
                query.discountPrice = {};
                if (minPrice) query.discountPrice.$gte = Number(minPrice);
                if (maxPrice) query.discountPrice.$lte = Number(maxPrice);
            }

            const ratings = searchParams.get('ratings');
            if (ratings) {
                const ratingValues = ratings.split(',').map(Number).filter(n => !isNaN(n) && n > 0);
                if (ratingValues.length > 0) {
                    query.rating = { $gte: Math.min(...ratingValues) };
                }
            }
            
            let sortOption: Record<string, 1 | -1> = { bookings: -1, rating: -1 };
            const sortBy = searchParams.get('sortBy');
            if (sortBy === 'price-asc') {
                sortOption = { discountPrice: 1 };
            } else if (sortBy === 'price-desc') {
                sortOption = { discountPrice: -1 };
            } else if (sortBy === 'rating') {
                sortOption = { rating: -1 };
            }

            const tours = await Tour.find(query)
                .select(`${QUERY_FIELDS} category`)
                .populate(publicKinds('name'))
                .populate(publicPlace('name slug'))
                .sort(sortOption)
                .limit(50)
                .lean();

            return NextResponse.json({ success: true, data: tours.map((tour) => withCustomerPrice(tour as CustomerPricedTour)) });
        }

        // Enhanced live search with flexible matching
        const searchConditions = createLiveSearchConditions(searchQuery);
        
        if (!searchConditions) {
            return NextResponse.json({ success: true, data: [] });
        }

        // Keep both OR clauses. Spreading the tenant filter over the search
        // conditions used to overwrite the keyword clause, returning unrelated
        // records and allowing stale cross-tenant Algolia results to dominate.
        const tours = await Tour.find({
            ...PUBLIC_CONTENT_FILTER,
            $and: [searchConditions, DEFAULT_TENANT_FILTER],
        })
            .select(QUERY_FIELDS)
            .populate(publicPlace('name slug'))
            .sort({ rating: -1, bookings: -1 }) // Prioritize high-rated popular tours
            .limit(30)
            .lean();

        return NextResponse.json({ success: true, data: rankLiveSearchResults(tours, searchQuery).slice(0, 10).map((tour) => withCustomerPrice(tour as CustomerPricedTour)) });

    } catch (error) {
        console.error(error);
        return NextResponse.json({ success: false, message: 'Server Error' }, { status: 500 });
    }
}
