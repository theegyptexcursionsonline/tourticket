import { NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import { listPublicAttractionPages } from '@/lib/attractionPages/publicList';

// List of published pages as cards: `?limit=` (up to 500) and `?page=`.
// A full page, localized, comes from /api/attraction-pages/[slug].
export async function GET(request: Request) {
  try {
    await dbConnect();
    const list = await listPublicAttractionPages(new URL(request.url).searchParams);
    return NextResponse.json({ success: true, ...list });
  } catch (error) {
    console.error('Error fetching published attraction pages:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch attraction pages' }, { status: 500 });
  }
}
