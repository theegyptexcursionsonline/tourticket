// GET /api/search/on-sale — the public trips (with their price) and articles. The search box asks an
// outside index that also remembers withdrawn ones; it shows a result only when it is in here.
import { NextResponse } from 'next/server';
import { getOnSale } from '@/lib/search/onSale';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return NextResponse.json(await getOnSale(), { headers: { 'Cache-Control': 'public, max-age=60' } });
  } catch (error) {
    console.error('Failed to read what is on sale:', error);
    return NextResponse.json({ message: 'The list could not be read' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
