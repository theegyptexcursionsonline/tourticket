// GET /api/tours/[tourId]/panel?locale=ar — what the booking panel needs of one published trip.
import { NextResponse } from 'next/server';
import { readTripPanel } from '@/lib/content/categoryTour';
import { defaultLocale, locales } from '@/i18n/config';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request, { params }: { params: Promise<{ tourId: string }> }) {
  const { tourId } = await params;
  if (!/^[a-f0-9]{24}$/i.test(tourId)) {
    return NextResponse.json({ message: 'A valid tour ID is required' }, { status: 400, headers });
  }
  const asked = new URL(request.url).searchParams.get('locale');
  const locale = asked && (locales as readonly string[]).includes(asked) ? asked : defaultLocale;
  try {
    const trip = await readTripPanel(tourId, locale);
    return trip
      ? NextResponse.json(trip, { headers })
      : NextResponse.json({ message: 'Tour not found' }, { status: 404, headers });
  } catch (error) {
    console.error('Failed to read a trip for the booking panel:', error);
    return NextResponse.json({ message: 'The trip could not be read' }, { status: 500, headers });
  }
}
