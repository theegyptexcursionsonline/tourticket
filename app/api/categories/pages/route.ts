import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import { listPublicAttractionPages } from '@/lib/attractionPages/publicList';

export async function GET(request: NextRequest) {
  try {
    await dbConnect();
    const { data, pagination } = await listPublicAttractionPages(request.nextUrl.searchParams, { pageType: 'category' });
    // Cards never had a use for the bodies and translations that made this 1.3 MB.
    return NextResponse.json({
      success: true,
      data: data.map((page) => ({ ...page, isPublished: true })),
      pagination,
    });
  } catch (error) {
    console.error('Error fetching category pages:', error);
    return NextResponse.json({ 
      success: false, 
      error: 'Failed to fetch category pages' 
    }, { status: 500 });
  }
}
