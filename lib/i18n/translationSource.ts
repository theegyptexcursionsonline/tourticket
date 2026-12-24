import { createHash } from 'node:crypto';
import {
  destinationStructuredFields,
  destinationTranslationFields,
  imageMetadataStructuredField,
  tourTranslationFields,
  type StructuredTranslationSpec,
  type TranslationFieldDef,
} from './translationFields';

export type FieldValues = Record<string, string | string[]>;

/**
 * Fallback mappings: if a field is empty, derive it from another field.
 * e.g. metaTitle → title, metaDescription → description
 */
const FIELD_FALLBACKS: Record<string, { from: string; transform?: (v: string) => string }> = {
  metaTitle: { from: 'title', transform: (v) => v.length > 60 ? v.slice(0, 57) + '...' : v },
  metaDescription: { from: 'description', transform: (v) => v.length > 160 ? v.slice(0, 157) + '...' : v },
};

// A few translatable values live one level down (destination temperatures are
// stored as averageTemperature.summer/winter), so the flat field list reaches
// them through a synthetic key.
const NESTED_SOURCES: Record<string, [string, string]> = {
  summerTemperature: ['averageTemperature', 'summer'],
  winterTemperature: ['averageTemperature', 'winter'],
};

export function extractFields(doc: Record<string, unknown>, fieldDefs: TranslationFieldDef[]): FieldValues {
  const fields: FieldValues = {};
  for (const def of fieldDefs) {
    const nested = NESTED_SOURCES[def.key];
    let val = nested
      ? (doc[nested[0]] as Record<string, unknown> | undefined)?.[nested[1]]
      : doc[def.key];

    // Apply fallback if field is empty
    if ((!val || (typeof val === 'string' && !val.trim()) || (Array.isArray(val) && val.length === 0)) && FIELD_FALLBACKS[def.key]) {
      const fallback = FIELD_FALLBACKS[def.key];
      const source = doc[fallback.from];
      if (typeof source === 'string' && source.trim()) {
        val = fallback.transform ? fallback.transform(source) : source;
      }
    }

    if (typeof val === 'string') {
      fields[def.key] = val;
    } else if (Array.isArray(val)) {
      const filtered = val.filter((item): item is string => typeof item === 'string');
      if (filtered.length > 0) fields[def.key] = filtered;
    }
  }
  return fields;
}

export type TranslationKind = 'tour' | 'destination';

/** `lists` are text lists inside an entry, e.g. what one itinerary stop includes. */
export type BlockSpec = StructuredTranslationSpec & { lists?: string[] };

/** Everything a customer can read, by item. The first field of a block names its entries. */
export const contentShape: Record<TranslationKind, { fields: TranslationFieldDef[]; blocks: BlockSpec[] }> = {
  tour: {
    fields: tourTranslationFields,
    blocks: [
      { key: 'itinerary', fields: ['title', 'description', 'location'], lists: ['includes'] },
      { key: 'faq', fields: ['question', 'answer'] },
      { key: 'bookingOptions', fields: ['label', 'description', 'badge'] },
      { key: 'addOns', fields: ['name', 'description'] },
      imageMetadataStructuredField,
    ],
  },
  destination: { fields: destinationTranslationFields, blocks: destinationStructuredFields },
};

export const textOf = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
export const textsOf = (value: unknown): string[] => (Array.isArray(value) ? value.map(textOf) : []);
export const entriesOf = (value: unknown): Record<string, unknown>[] =>
  (Array.isArray(value) ? value.map((item) => (item && typeof item === 'object' ? item as Record<string, unknown> : {})) : []);

/**
 * One piece of English text in one field. It is named by the words themselves,
 * not by its position, so it still means the same thing after a list is reordered.
 */
export const pieceId = (path: string, text: string): string =>
  createHash('sha256').update(`${path}\n${text}`).digest('hex').slice(0, 32);
