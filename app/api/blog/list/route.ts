import { NextRequest, NextResponse } from 'next/server';
import { readBlogPage } from '@/lib/blog/blogList';
import { BLOG_CATEGORIES } from '@/lib/blog/blogDisplay';
import { searchLocale } from '@/lib/search/tourSearch';

// Public: further pages, a search or a category of the blog list, as cards.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const category = params.get('category') || '';
  if (category && !(BLOG_CATEGORIES as readonly string[]).includes(category)) {
    return NextResponse.json({ error: 'Unknown category.' }, { status: 400 });
  }
  const wanted = params.get('page') || '1';
  const page = /^[1-9]\d{0,4}$/.test(wanted) ? Number(wanted) : 1;
  try {
    const result = await readBlogPage({
      locale: searchLocale(params.get('locale')),
      page,
      search: params.get('q') || '',
      category,
    });
    return NextResponse.json(result, { headers: { 'Cache-Control': 'public, max-age=60' } });
  } catch (error) {
    console.error('Blog list error:', error instanceof Error ? error.name : 'unknown_error');
    // Not an empty list: the page has to say that loading failed.
    return NextResponse.json({ error: 'The articles could not be loaded.' }, { status: 500 });
  }
}
