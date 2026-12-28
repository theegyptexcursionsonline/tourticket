// app/api/tours/public/route.ts (PUBLIC API)
import dbConnect from '@/lib/dbConnect';
import Tour from '@/lib/models/Tour';
import { NextResponse } from 'next/server';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { CUSTOMER_PRICE_FIELDS, withCustomerPrice, type CustomerPricedTour } from '@/lib/pricing/effectivePrice';
import { PUBLIC_CONTENT_FILTER, publicPlace } from '@/lib/content/publicContentFilter';

export async function GET() {
  await dbConnect();
  try {
    // Only return public tour data
    // Only show tours from the default tenant (exclude German/other tenant tours)
    const tours = await Tour.find(
      {
        ...PUBLIC_CONTENT_FILTER,
        $and: [
          {
            $or: [
              { isActive: true },
              { isActive: { $exists: false } },
            ],
          },
          DEFAULT_TENANT_FILTER,
        ],
      },
    )
      .select(`destination title duration ${CUSTOMER_PRICE_FIELDS}`)
      .populate(publicPlace('name slug'))
      .lean();
    
    const response = NextResponse.json({
      success: true,
      data: tours.map((tour) => withCustomerPrice(tour as unknown as CustomerPricedTour))
    });

    // NO CACHING - Real-time data from admin panel
    response.headers.set(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, max-age=0'
    );

    return response;
  } catch {
    return NextResponse.json(
      { success: false, error: 'Failed to fetch tours' }, 
      { status: 500 }
    );
  }
}
