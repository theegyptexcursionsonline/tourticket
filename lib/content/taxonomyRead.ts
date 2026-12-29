// The site's cities and categories, read once per request and joined in memory.
//
// The database is a long way from the servers that draw the pages (about 0.12 s there and
// back), so what a page costs is how many reads wait for each other. A populate() is always
// one more wait. There are a dozen cities and a dozen categories: reading them beside the
// page's own record removes that wait. Nothing is kept for the next request.
import { cache } from 'react';
import type { Model } from 'mongoose';
import Destination from '@/lib/models/Destination';
import Category from '@/lib/models/Category';
import { DEFAULT_TENANT_FILTER } from '@/lib/tenant/defaultTenantFilter';
import { spokenFields } from '@/lib/content/storefrontTourPayload';

export type TaxonomyRecord = Record<string, unknown> & {
  _id: unknown;
  slug?: string;
  isPublished?: boolean;
  archivedAt?: unknown;
};
export type TaxonomyIndex = Map<string, TaxonomyRecord>;

const WORDS = ['name', 'description', 'longDescription', 'country', 'metaTitle', 'metaDescription'];
/** What links and labels need, with the page language's words only. */
const linkFields = (locale: string) => [
  'name', 'slug', 'urlType', 'parentPage', 'isPublished', 'archivedAt',
  ...WORDS.map((word) => `translations.${locale}.${word}`),
].join(' ');

const read = async (model: unknown, fields: string): Promise<TaxonomyIndex> => {
  const rows = await (model as Model<TaxonomyRecord>).find({ ...DEFAULT_TENANT_FILTER }).select(fields).lean<TaxonomyRecord[]>();
  return new Map(rows.map((row) => [String(row._id), row]));
};

export const readCitySlugs = cache(() => read(Destination, 'slug'));
/** What `populate('categoryId', 'name slug')` gives a page. */
export const readCategoryNames = cache(() => read(Category, 'name slug'));
export const readTaxonomy = cache(async (locale: string) => {
  const [destinations, categories] = await Promise.all([
    read(Destination, linkFields(locale)),
    read(Category, linkFields(locale)),
  ]);
  return { destinations, categories };
});

/** Names for trip cards, with the words `populate(publicPlace(...))` would bring. */
export const readCardNames = cache(async (locale: string) => {
  const fields = `name slug isPublished archivedAt ${spokenFields(locale, ['name'])}`;
  const [destinations, categories] = await Promise.all([read(Destination, fields), read(Category, fields)]);
  return { destinations, categories };
});

const idOf = (reference: unknown) => (reference === null || reference === undefined ? '' : String(reference));

/** The record behind a reference, or null, as populate() gives it. */
export function joinOne(index: TaxonomyIndex, reference: unknown, accept: (row: TaxonomyRecord) => boolean = () => true): TaxonomyRecord | null {
  const row = index.get(idOf(reference));
  return row && accept(row) ? row : null;
}

/** The records behind a list of references, in its order, without the ones that do not count. */
export function joinMany(index: TaxonomyIndex, references: unknown, accept?: (row: TaxonomyRecord) => boolean): TaxonomyRecord[] {
  return (Array.isArray(references) ? references : references ? [references] : [])
    .map((reference) => joinOne(index, reference, accept))
    .filter((row): row is TaxonomyRecord => row !== null);
}

/** PUBLIC_CONTENT_FILTER for a record already read. */
export const isPublicRecord = (row: TaxonomyRecord) => row.isPublished === true && !row.archivedAt;
