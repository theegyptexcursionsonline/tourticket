import AttractionPage from '@/lib/models/AttractionPage';
import Category from '@/lib/models/Category';
import Destination from '@/lib/models/Destination';
import Tour from '@/lib/models/Tour';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { PUBLIC_CONTENT_FILTER } from '@/lib/content/publicContentFilter';
import { INTERNAL_LINK_LOCALES, type InternalLinkBlockValue, type InternalLinkLocale } from '@/lib/navigation/internalLinks';

// The wording the block starts with, in the site languages.
const STARTING_WORDS: Record<string, Partial<Record<InternalLinkLocale, string>>> = {
  'Explore Egypt': { ar: 'استكشف مصر', de: 'Ägypten entdecken', fr: 'Explorer l’Égypte', es: 'Explora Egipto' },
  Destinations: { ar: 'الوجهات', de: 'Reiseziele', fr: 'Destinations', es: 'Destinos' },
  'Top attraction categories': { ar: 'أبرز فئات المعالم', de: 'Beliebte Kategorien', fr: 'Principales catégories', es: 'Categorías principales' },
  'Popular attractions': { ar: 'معالم شهيرة', de: 'Beliebte Sehenswürdigkeiten', fr: 'Sites populaires', es: 'Atracciones populares' },
  'Top Attractions in Egypt': { ar: 'أبرز المعالم في مصر', de: 'Top-Sehenswürdigkeiten in Ägypten', fr: 'Les incontournables en Égypte', es: 'Principales atracciones de Egipto' },
  'Tours in Egypt': { ar: 'جولات في مصر', de: 'Touren in Ägypten', fr: 'Excursions en Égypte', es: 'Tours en Egipto' },
  'Things to do in Egypt': { ar: 'أنشطة في مصر', de: 'Aktivitäten in Ägypten', fr: 'Que faire en Égypte', es: 'Qué hacer en Egipto' },
};

const LINKED_RECORD = /^(destination|category|page|tour)-([0-9a-f]{24})$/;
type Kind = 'destination' | 'category' | 'page' | 'tour';

// A record re-created since staff saved the link has a new id under the same
// address, so a link is matched by either.
const addressOf = (href: string) => href.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '';

/**
 * Staff usually write these links in English only. The place, category, page or
 * tour behind a link has its own translated name; use that wherever staff wrote
 * nothing in the visitor's language. Their own wording always wins, and a link
 * whose record has no translation stays as written.
 */
export async function withStoredLinkNames(value: InternalLinkBlockValue, language: string): Promise<InternalLinkBlockValue> {
  const locale = INTERNAL_LINK_LOCALES.find((candidate) => candidate === language);
  if (!locale || locale === 'en') return value;

  const wanted: Record<Kind, Array<{ id: string; slug: string }>> = { destination: [], category: [], page: [], tour: [] };
  for (const link of value.groups.flatMap((group) => group.links)) {
    const match = link.label[locale] ? null : LINKED_RECORD.exec(link.id);
    if (match) wanted[match[1] as Kind].push({ id: match[2], slug: addressOf(link.href) });
  }

  const names = new Map<string, string>();
  const read = async (kind: Kind, field: 'name' | 'title', find: (links: Array<{ id: string; slug: string }>) => PromiseLike<unknown[]>) => {
    if (wanted[kind].length === 0) return;
    for (const row of await find(wanted[kind]) as Array<{ _id: unknown; slug?: string; translations?: Record<string, Record<string, unknown>> }>) {
      const name = row.translations?.[locale]?.[field];
      if (typeof name === 'string' && name.trim()) {
        names.set(`${kind}-${String(row._id)}`, name.trim());
        if (row.slug) names.set(`${kind}/${row.slug}`, name.trim());
      }
    }
  };
  const scope = (links: Array<{ id: string; slug: string }>) => ({
    // Beside the site filter's own `$or`, never in place of it.
    $and: [DEFAULT_TENANT_FILTER, { $or: [{ _id: { $in: links.map((link) => link.id) } }, { slug: { $in: links.map((link) => link.slug).filter(Boolean) } }] }],
    ...PUBLIC_CONTENT_FILTER,
  });
  await Promise.all([
    read('destination', 'name', (links) => Destination.find(scope(links)).select(`slug translations.${locale}.name`).lean()),
    read('category', 'name', (links) => Category.find(scope(links)).select(`slug translations.${locale}.name`).lean()),
    read('page', 'title', (links) => AttractionPage.find(scope(links)).select(`slug translations.${locale}.title`).lean()),
    read('tour', 'title', (links) => Tour.find(scope(links)).select(`slug translations.${locale}.title`).lean()),
  ]);

  const words = (text: InternalLinkBlockValue['heading']) => {
    const known = text[locale] ? undefined : STARTING_WORDS[text.en ?? '']?.[locale];
    return known ? { ...text, [locale]: known } : text;
  };
  return {
    ...value,
    heading: words(value.heading),
    groups: value.groups.map((group) => ({
      ...group,
      title: words(group.title),
      links: group.links.map((link) => {
        const name = names.get(link.id) ?? names.get(`${link.id.split('-')[0]}/${addressOf(link.href)}`);
        return name && !link.label[locale] ? { ...link, label: { ...link.label, [locale]: name } } : link;
      }),
    })),
  };
}
