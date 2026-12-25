// app/api/admin/hero-settings/images/[imageIndex]/route.ts
import { withAdminAudit } from '@/lib/admin/adminAudit';
import { NextRequest, NextResponse } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import HeroSettings from '@/lib/models/HeroSettings';
import { verifyAdmin } from '@/lib/auth/verifyAdmin';
import { revalidateStorefrontContent } from '@/lib/storefront/revalidateTourStorefront';

async function DELETEHandler(
  request: NextRequest,
  { params }: { params: Promise<{ imageIndex: string }> }
) {
  // Verify admin authentication
  const auth = await verifyAdmin(request);
  if (auth instanceof NextResponse) return auth;

  try {
    await dbConnect();
    
    const { imageIndex: imageIndexStr } = await params;
    const heroSettings = await HeroSettings.findOne({ isActive: true, ...DEFAULT_TENANT_FILTER });
    
    if (!heroSettings) {
      return NextResponse.json(
        { success: false, error: 'Hero settings not found' },
        { status: 404 }
      );
    }

    const imageIndex = parseInt(imageIndexStr);
    
    if (imageIndex < 0 || imageIndex >= heroSettings.backgroundImages.length) {
      return NextResponse.json(
        { success: false, error: 'Image not found' },
        { status: 404 }
      );
    }

    // Don't allow deletion if it's the only image
    if (heroSettings.backgroundImages.length === 1) {
      return NextResponse.json(
        { success: false, error: 'Cannot delete the last background image' },
        { status: 400 }
      );
    }

    const deletedImage = heroSettings.backgroundImages[imageIndex];
    heroSettings.backgroundImages.splice(imageIndex, 1);

    // If the deleted image was active, set the first remaining image as active
    if (deletedImage.isActive && heroSettings.backgroundImages.length > 0) {
      heroSettings.backgroundImages[0].isActive = true;
      heroSettings.currentActiveImage = heroSettings.backgroundImages[0].desktop;
    }

    await heroSettings.save();
    revalidateStorefrontContent();

    return NextResponse.json({
      success: true,
      data: heroSettings,
      message: 'Background image deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting background image:', error);
    const message = error instanceof Error ? error.message : 'Unknown server error';
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}

export const DELETE = withAdminAudit(DELETEHandler);
