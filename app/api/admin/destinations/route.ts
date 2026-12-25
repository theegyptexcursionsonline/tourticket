// app/api/admin/destinations/route.ts
import { withAdminAudit } from '@/lib/admin/adminAudit';
import dbConnect from '@/lib/dbConnect';
import Destination from '@/lib/models/Destination';
import { NextRequest, NextResponse } from 'next/server';
import { MongoError } from 'mongodb';
import { verifyAdmin } from '@/lib/auth/verifyAdmin';
import { changeOnCreate } from '@/lib/i18n/translationSave';
import { translateAfterSave } from '@/lib/i18n/translationRuns';
import Tour from '@/lib/models/Tour';
import {
  dedupeAdminDestinations,
  normalizeDestinationSlug,
} from '@/lib/admin/destinationDeduplication';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { revalidateStorefrontContent } from '@/lib/storefront/revalidateTourStorefront';
import { sanitizeContentNavigation } from '@/lib/content/contentNavigation';
import { ParentPageValidationError, validateParentPageSelection } from '@/lib/content/validateParentPage';
import { auditStamp } from '@/lib/admin/auditStamp';

export async function GET(request: NextRequest) {
  // Verify admin authentication
  const auth = await verifyAdmin(request);
  if (auth instanceof NextResponse) return auth;

  await dbConnect();
  try {
    const [destinations, tours] = await Promise.all([
      // Default-tenant scope so other-tenant Destination records (e.g.
      // German aegypten-ausfluege variants) don't appear as duplicate
      // cards in the EEO admin.
      Destination.find({ ...DEFAULT_TENANT_FILTER, archivedAt: null }).select('+createdBy +updatedBy').sort({ name: 1 }).lean(),
      Tour.find({ ...DEFAULT_TENANT_FILTER }).select('destination').lean(),
    ]);
    const tourCounts: Record<string, number> = {};
    tours.forEach((tour) => {
      const destId = tour.destination?.toString();
      if (destId) {
        tourCounts[destId] = (tourCounts[destId] || 0) + 1;
      }
    });

    return NextResponse.json({
      success: true,
      data: dedupeAdminDestinations(destinations, tourCounts),
    });
  } catch (error) {
    return NextResponse.json({ success: false, error: (error as Error).message }, { status: 500 });
  }
}

async function POSTHandler(request: NextRequest) {
  // Verify admin authentication
  const auth = await verifyAdmin(request);
  if (auth instanceof NextResponse) return auth;

  await dbConnect();
  try {
    const body = await request.json();
    Object.assign(body, sanitizeContentNavigation(body));
    body.tenantId = 'default';
    delete body.$set;
    delete body.$unset;
    delete body.archivedAt;
    delete body.archivedBy;
    delete body.createdBy;
    delete body.updatedBy;
    
    // For POST (creation), we still need required fields
    const requiredFields = ['name', 'country', 'description', 'image'];
    const missingFields = requiredFields.filter(field => !body[field]?.trim?.());
    
    if (missingFields.length > 0) {
      return NextResponse.json({ 
        success: false, 
        error: `Missing required fields: ${missingFields.join(', ')}` 
      }, { status: 400 });
    }
    
    // Auto-generate slug if not provided
    if (!body.slug && body.name) {
      body.slug = normalizeDestinationSlug(body.name);
    }

    if (body.slug) {
      body.slug = normalizeDestinationSlug(body.slug);
    }

    body.parentPage = await validateParentPageSelection({
      parentPage: body.parentPage,
      currentSlug: body.slug,
      tenantFilter: DEFAULT_TENANT_FILTER,
    });

    const duplicateQuery: Array<Record<string, string>> = [];
    if (body.slug) duplicateQuery.push({ slug: String(body.slug) });
    if (body.name) duplicateQuery.push({ name: String(body.name).trim() });

    if (duplicateQuery.length > 0) {
      // Admin creates default-site destinations only — tenant docs may reuse names/slugs.
      const existingDestination = await Destination.findOne({
        $and: [DEFAULT_TENANT_FILTER, { $or: duplicateQuery }],
      }).collation({
        locale: 'en',
        strength: 2,
      });

      if (existingDestination) {
        return NextResponse.json({
          success: false,
          error: `Destination "${body.name || body.slug}" already exists.`,
        }, { status: 409 });
      }
    }
    
    // Set default values for required fields if not provided
    if (!body.currency) body.currency = 'USD';
    if (!body.timezone) body.timezone = 'UTC';
    if (!body.bestTimeToVisit) body.bestTimeToVisit = 'Year-round';
    if (!body.coordinates) {
      body.coordinates = { lat: 0, lng: 0 }; // Default coordinates
    }

    const author = auditStamp(auth);
    if (author) {
      body.createdBy = author;
      body.updatedBy = author;
    }
    
    const destination = await Destination.create(body);
    revalidateStorefrontContent();

    // In the background; the editor is told if it does not finish.
    await translateAfterSave('destination', String(destination._id), changeOnCreate('destination', destination, body.translations));

    return NextResponse.json({ success: true, data: destination }, { status: 201 });

  } catch (error) {
    if (error instanceof ParentPageValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    if ((error as MongoError).code === 11000) {
      const keyValue = (error as MongoError & { keyValue?: Record<string, unknown> }).keyValue || {};
      const field = Object.keys(keyValue)[0] || 'field';
      return NextResponse.json({ success: false, error: `Destination with this ${field} already exists.` }, { status: 409 });
    }
    return NextResponse.json({ success: false, error: (error as Error).message }, { status: 400 });
  }
}

export const POST = withAdminAudit(POSTHandler);
