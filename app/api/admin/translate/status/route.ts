import { NextRequest, NextResponse } from 'next/server';
import { isValidObjectId } from 'mongoose';
import { verifyAdmin } from '@/lib/auth/verifyAdmin';
import dbConnect from '@/lib/dbConnect';
import Tour from '@/lib/models/Tour';
import Destination from '@/lib/models/Destination';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { readTranslationRun } from '@/lib/i18n/translationRuns';

export const dynamic = 'force-dynamic';

/** Did the latest automatic translation of this tour or destination finish? */
export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (auth instanceof NextResponse) return auth;

  const modelType = request.nextUrl.searchParams.get('modelType');
  const id = request.nextUrl.searchParams.get('id') ?? '';
  if ((modelType !== 'tour' && modelType !== 'destination') || !isValidObjectId(id)) {
    return NextResponse.json({ success: false, error: 'Unknown item' }, { status: 400 });
  }

  try {
    await dbConnect();
    const owned = { _id: id, ...DEFAULT_TENANT_FILTER };
    const inScope = modelType === 'tour' ? await Tour.exists(owned) : await Destination.exists(owned);
    if (!inScope) return NextResponse.json({ success: false, error: `${modelType} not found` }, { status: 404 });
    return NextResponse.json(
      { success: true, data: await readTranslationRun(modelType, id) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Translation status error:', error);
    return NextResponse.json({ success: false, error: 'Translation status unavailable' }, { status: 500 });
  }
}
