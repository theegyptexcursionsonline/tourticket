import { NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import { listPublicAttractionPages } from '@/lib/attractionPages/publicList';

// The attraction half of /api/attraction-pages, with the same paging.
export async function GET(request: Request) {
  try {
    await dbConnect();
    const list = await listPublicAttractionPages(new URL(request.url).searchParams, { pageType: 'attraction' });
    return NextResponse.json({ success: true, ...list });
  } catch (error) {
    console.error('Error fetching attractions:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch attractions' }, { status: 500 });
  }
}
