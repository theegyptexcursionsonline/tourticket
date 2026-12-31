import fs from 'node:fs';
import path from 'node:path';
import { proxy } from '@/proxy';
import { legacySeoRedirectPath } from '@/lib/routing/legacySeoRedirects';

jest.mock('next/server', () => {
  const response = (status: number, values: Record<string, string>) => ({
    status,
    headers: {
      get: (name: string) => values[name.toLowerCase()] ?? null,
      set: (name: string, value: string) => { values[name.toLowerCase()] = value; },
    },
  });
  return {
    NextRequest: jest.fn(),
    NextResponse: {
      rewrite: (url: URL) => response(200, { 'x-middleware-rewrite': url.toString() }),
      redirect: (url: URL, status = 307) => response(status, { location: url.toString() }),
      next: () => response(200, {}),
    },
  };
});

// Stands in for the language routing: reaching it means no redirect was issued here.
jest.mock('next-intl/middleware', () => ({
  __esModule: true,
  default: () => () => ({ status: 200, headers: { get: (name: string) => (name === 'x-handled-by' ? 'language-routing' : null) } }),
}));

const requestFor = (input: string, method = 'GET') => {
  const url = new URL(input) as URL & { clone: () => URL };
  url.clone = () => new URL(url.toString());
  return {
    method,
    url: url.toString(),
    headers: new Headers({ host: url.host }),
    cookies: { get: () => undefined },
    nextUrl: url,
  } as never;
};

const SITE = 'https://egypt-excursionsonline.com';

describe('legacySeoRedirectPath', () => {
  it('sends the previous sitemap address to the current sitemap, and nothing else that looks like it', () => {
    expect(legacySeoRedirectPath('/page-sitemap.xml')).toBe('/sitemap.xml');
    for (const other of ['/sitemap.xml', '/post-sitemap.xml', '/page-sitemap.xml/', '/es/page-sitemap.xml', '/page-sitemap']) {
      expect(legacySeoRedirectPath(other)).toBeNull();
    }
  });

  it('collapses a language prefix written twice to the same page in the same language', () => {
    expect(legacySeoRedirectPath('/es/es/hurghada-camel-dinner-show')).toBe('/es/hurghada-camel-dinner-show');
    expect(legacySeoRedirectPath('/de/de/cairo-tours/day-trips')).toBe('/de/cairo-tours/day-trips');
    expect(legacySeoRedirectPath('/ar/ar/ar/blog')).toBe('/ar/blog');
    expect(legacySeoRedirectPath('/fr/fr')).toBe('/fr');
    // The default language has no prefix on this site.
    expect(legacySeoRedirectPath('/en/en/about')).toBe('/about');
  });

  it('never picks a language when the path names two different ones', () => {
    for (const ambiguous of [
      '/ar/fr/sharm-beach-desert-horse-riding-tour',
      '/es/de/cairo',
      '/fr/en/about',
      '/es/es/fr/cairo',
      '/en/es/cairo',
    ]) {
      expect(legacySeoRedirectPath(ambiguous)).toBeNull();
    }
  });

  it('keeps the requested language for a renamed page', () => {
    expect(legacySeoRedirectPath('/about-us')).toBe('/about');
    expect(legacySeoRedirectPath('/es/about-us')).toBe('/es/about');
    expect(legacySeoRedirectPath('/en/about-us')).toBe('/about');
    expect(legacySeoRedirectPath('/about-us/team')).toBeNull();
  });

  it('sends a shortened attraction address to the same attraction in the same language', () => {
    const renamed: Array<[string, string]> = [
      ['/hurghada-attractions/careless-reef-hurghada', '/hurghada-attractions/careless-reef'],
      [
        '/cairo-attractions/church-of-st-george-greek-orthodox-in-coptic-cairo',
        '/cairo-attractions/church-of-st-george',
      ],
    ];
    for (const [from, to] of renamed) {
      expect(legacySeoRedirectPath(from)).toBe(to);
      for (const locale of ['ar', 'es', 'fr', 'de']) {
        expect(legacySeoRedirectPath(`/${locale}${from}`)).toBe(`/${locale}${to}`);
      }
      // The default language has no prefix on this site.
      expect(legacySeoRedirectPath(`/en${from}`)).toBe(to);
      // The current address is never redirected again.
      expect(legacySeoRedirectPath(to)).toBeNull();
      expect(legacySeoRedirectPath(`/es${to}`)).toBeNull();
    }
  });

  it('matches a renamed attraction by its whole address only', () => {
    for (const other of [
      // the old name under another city, or with no city
      '/cairo-attractions/careless-reef-hurghada',
      '/careless-reef-hurghada',
      '/es/careless-reef-hurghada',
      '/hurghada-tours/careless-reef-hurghada',
      '/church-of-st-george-greek-orthodox-in-coptic-cairo',
      '/giza-attractions/church-of-st-george-greek-orthodox-in-coptic-cairo',
      // longer, shorter or deeper than the old address
      '/hurghada-attractions/careless-reef-hurghada-tour',
      '/hurghada-attractions/careless-reef-hurghada/reviews',
      '/hurghada-attractions/careless-reef-hurgha',
      '/cairo-attractions/church-of-st-george-greek-orthodox',
      '/cairo-attractions/church-of-st-george-in-coptic-cairo',
      // two different languages stay ambiguous
      '/ar/fr/hurghada-attractions/careless-reef-hurghada',
      // other old addresses that only resemble a current page
      '/makadi-bay-snorkelling-diving-island-trip',
      '/es/tour/sharm-el-sheikh-glass-bottom-boat-tour-private-transfer',
      '/fr/hurghada-giftun-island-snorkeling-cruise',
    ]) {
      expect(legacySeoRedirectPath(other)).toBeNull();
    }
  });

  it('leaves every ordinary public path alone', () => {
    for (const valid of [
      '/', '/es', '/egypt', '/ar/cairo-attractions/egyptian-geology-museum', '/es/cairo-coptic-islamic-heritage-tour',
      '/about', '/de/about', '/essaouira-tour', '/es/escape-room', '/categories/luxury', '/fr/interests/light-shows',
      '/makadi-bay-snorkelling-diving-island-trip', '/es/tour/some-tour',
    ]) {
      expect(legacySeoRedirectPath(valid)).toBeNull();
    }
  });
});

describe('retired public addresses at the proxy', () => {
  it('answers the old sitemap with one permanent redirect and keeps the query', async () => {
    const response = await proxy(requestFor(`${SITE}/page-sitemap.xml?from=console`));
    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe(`${SITE}/sitemap.xml?from=console`);
  });

  it('redirects a renamed attraction once, keeping the language and the query', async () => {
    const spanish = await proxy(
      requestFor(`${SITE}/es/hurghada-attractions/careless-reef-hurghada?utm_source=google&date=2027-01-05`),
    );
    expect(spanish.status).toBe(308);
    expect(spanish.headers.get('location')).toBe(
      `${SITE}/es/hurghada-attractions/careless-reef?utm_source=google&date=2027-01-05`,
    );

    const english = await proxy(
      requestFor(`${SITE}/cairo-attractions/church-of-st-george-greek-orthodox-in-coptic-cairo`, 'HEAD'),
    );
    expect(english.status).toBe(308);
    expect(english.headers.get('location')).toBe(`${SITE}/cairo-attractions/church-of-st-george`);

    // The page it lands on is served, not redirected again.
    const landed = await proxy(requestFor(`${SITE}/es/hurghada-attractions/careless-reef`));
    expect(landed.headers.get('location')).toBeNull();
  });

  it('does not redirect a renamed attraction for a non-read request or on the dashboard hosts', async () => {
    const posted = await proxy(requestFor(`${SITE}/es/hurghada-attractions/careless-reef-hurghada`, 'POST'));
    expect(posted.headers.get('location')).toBeNull();
    const dashboard = await proxy(
      requestFor('https://dashboard2.egypt-excursionsonline.com/hurghada-attractions/careless-reef-hurghada'),
    );
    expect(dashboard.headers.get('location')).toBeNull();
  });

  it('answers HEAD the same way as GET', async () => {
    const response = await proxy(requestFor(`${SITE}/es/es/cairo-private-pharaonic-village-tour`, 'HEAD'));
    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe(`${SITE}/es/cairo-private-pharaonic-village-tour`);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('does not redirect a %s request', async (method) => {
    for (const target of ['/es/es/cairo', '/about-us', '/page-sitemap.xml']) {
      const response = await proxy(requestFor(`${SITE}${target}`, method));
      expect(response.status).toBe(200);
      expect(response.headers.get('location')).toBeNull();
    }
  });

  it('hands a path with two different languages to the normal routing, unredirected', async () => {
    const response = await proxy(requestFor(`${SITE}/ar/fr/sharm-beach-desert-horse-riding-tour`));
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('x-handled-by')).toBe('language-routing');
  });

  it('leaves valid pages, removed pages and the live sitemap to their usual answers', async () => {
    for (const target of ['/egypt', '/es/cairo-coptic-islamic-heritage-tour', '/fr/categories/luxury', '/sitemap.xml']) {
      const response = await proxy(requestFor(`${SITE}${target}`));
      expect(response.headers.get('location')).toBeNull();
    }
  });

  it('does not apply storefront redirects on the dashboard hosts', async () => {
    for (const target of ['/about-us', '/es/es/cairo']) {
      const response = await proxy(requestFor(`https://dashboard2.egypt-excursionsonline.com${target}`));
      expect(response.headers.get('location')).toBeNull();
    }
  });
});

describe('old sitemap address at the CDN', () => {
  const config = fs.readFileSync(path.join(process.cwd(), 'netlify.toml'), 'utf8');

  it('redirects the exact old address permanently to the current sitemap', () => {
    expect(config).toMatch(
      /from = "\/page-sitemap\.xml"\n\s+to = "\/sitemap\.xml"\n\s+status = 301\n\s+force = true/,
    );
    expect(config).toMatch(
      /from = "https:\/\/www\.egypt-excursionsonline\.com\/page-sitemap\.xml"\n\s+to = "https:\/\/egypt-excursionsonline\.com\/sitemap\.xml"\n\s+status = 301/,
    );
  });

  it('lists both sitemap rules before the general www rule, because the first match wins', () => {
    const general = config.indexOf('from = "https://www.egypt-excursionsonline.com/*"');
    expect(general).toBeGreaterThan(-1);
    expect(config.indexOf('from = "https://www.egypt-excursionsonline.com/page-sitemap.xml"')).toBeLessThan(general);
    expect(config.indexOf('from = "/page-sitemap.xml"')).toBeLessThan(general);
  });

  it('adds no wildcard or language-changing redirect', () => {
    const rules = [...config.matchAll(/\[\[redirects\]\]\n\s+from = "([^"]+)"\n\s+to = "([^"]+)"/g)].map(([, from, to]) => ({ from, to }));
    const wildcards = rules.filter((rule) => rule.from.includes('*'));
    expect(wildcards).toEqual([
      { from: 'https://www.egypt-excursionsonline.com/*', to: 'https://egypt-excursionsonline.com/*' },
    ]);
  });
});
