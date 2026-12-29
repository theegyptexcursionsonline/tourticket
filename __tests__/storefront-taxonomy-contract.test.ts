import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = (relativePath: string) => readFileSync(join(process.cwd(), relativePath), 'utf8');

describe('storefront taxonomy cleanup', () => {
  it.each([
    'components/Header.tsx',
    'components/Header2.tsx',
    'components/Headersearch.tsx',
    'components/Footer.tsx',
    'components/Destinations.tsx',
    'components/DestinationsServer.tsx',
    'components/InterestGridServer.tsx',
    'components/PopularInterest.tsx',
    'components/PopularInterestServer.tsx',
    'app/[locale]/destinations/DestinationsClientPage.tsx',
    'app/[locale]/destinations/[slug]/DestinationPageClient.tsx',
    'app/[locale]/categories/[slug]/CategoryPageClient.tsx',
  ])('%s builds public taxonomy links through the canonical URL helper', (file) => {
    const fileSource = source(file);
    expect(fileSource).toContain('contentPath');
    expect(fileSource).not.toMatch(/href=\{`\/(?:categories|destinations)\/\$\{/);
  });

  it('keeps archived and empty taxonomy records out of homepage navigation', () => {
    const home = source('app/[locale]/HomePageServer.tsx');
    const layout = source('app/[locale]/layout.tsx');
    expect(home).toContain('archivedAt: null');
    expect(home).toContain('.filter((category) => category.tourCount > 0)');
    expect(layout).toContain('filterVisibleTaxonomyEntries');
    expect(layout).toContain('{ requireTours: true }');
  });

  it('renders real category thumbnails and an attraction-page section on Egypt', () => {
    const egypt = source('app/[locale]/egypt/page.tsx');
    expect(egypt).toContain('Boolean(category.heroImage)');
    expect(egypt).toContain('src={category.heroImage');
    expect(egypt).toContain('{text.attractionsTitle}');
    expect(egypt).toContain("pageType: 'attraction'");
    expect(egypt).toContain('attractionPagePath(');
  });

  it('keeps the tours index tenant-scoped and excludes archived tours', () => {
    const tours = source('app/[locale]/tours/page.tsx');
    expect(tours).toContain('archivedAt: null');
    expect(tours).toContain('...DEFAULT_TENANT_FILTER');
  });

  it('keeps the tours index response within the storefront card contract', () => {
    const tours = source('app/[locale]/tours/page.tsx');
    // Kept five minutes like the other lists; a failed read is never kept as an empty catalogue.
    expect(tours).toContain('export const revalidate = 300;');
    expect(tours).not.toContain('force-dynamic');
    expect(tours).toMatch(/async function loadAllTours[\s\S]*?readForKeptPage\(/);
    expect(tours).toContain("'pricingSummary'");
    expect(tours).toContain("'translations'");
    expect(tours).toContain('localizeReferences(localizedTour.category, locale');
    expect(tours).not.toContain(".populate('categories'");
    expect(tours).not.toContain("slug: { $in: candidateSlugs }");
    expect(tours).toContain('toToursIndexPayload(localizedTour)');
  });

  it('keeps destination navigation and payloads within the public response budget', () => {
    const cards = source('components/DestinationsServer.tsx');
    const detail = source('app/[locale]/destinations/[slug]/DestinationDetailContent.tsx');

    expect(cards.match(/prefetch=\{false\}/g)).toHaveLength(2);
    expect(detail).toContain('unstable_cache(');
    expect(detail).toContain("revalidate: 1800");
    expect(detail).toContain('.select(spokenTourSelect(DESTINATION_TOUR_SELECT, locale))');
    expect(detail).toContain('toDestinationTourPayload(localizedTour)');
    expect(detail).not.toContain("import CategoryModel from '@/lib/models/Category'");
  });

  it('keeps dark-mode practical-information text readable', () => {
    const css = source('app/globals.css');
    expect(css).toContain('[class~="text-gray-800"]');
    expect(css).toContain('[class~="text-gray-900"]');
    expect(css).toContain('[class~="text-slate-600"]');
    expect(css).toContain('color: #f8fafc !important;');
    expect(css).toContain('color: #cbd5e1 !important;');
  });
});
