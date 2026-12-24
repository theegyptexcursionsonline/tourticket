import { planTranslations, type TranslationChange } from './translationMerge';
import type { TranslationKind } from './translationSource';

type Doc = Record<string, unknown>;
const ATTEMPTS = 6;

/** Someone else kept writing to the same item; nothing of this save was stored. */
export class SavedMeanwhileError extends Error {
  constructor() { super('This item was being changed at the same moment. Please save again.'); }
}

/** Matches the item only while it is still the version that was read. */
export const asRead = (doc: Doc) => ({ updatedAt: doc.updatedAt ?? null });

/** A detached copy, so a later change to the document does not show in it. */
export const plain = (doc: unknown): Doc => {
  const record = doc as { toObject?: (options: object) => Doc };
  return typeof record.toObject === 'function' ? record.toObject({ flattenMaps: true }) : doc as Doc;
};

/** Take the translation fields out of a request; they are merged, never stored as sent. */
export function takeTranslations(body: Doc): { posted?: unknown; base?: unknown } {
  const { translations: posted, translationsBase: base } = body;
  for (const name of Object.keys(body)) if (/^translations(Base)?(\.|$)/.test(name)) delete body[name];
  return { posted: posted ?? undefined, base };
}

/**
 * Save an edit of a tour or destination together with what it means for the
 * translations. The two go in one write, and only onto the version that was
 * compared: a translation finishing in between is picked up, not overwritten.
 */
export async function saveWithTranslations<Saved>({ kind, values, posted, base, read, write }: {
  kind: TranslationKind;
  values: Doc;
  posted?: unknown;
  base?: unknown;
  read: () => Promise<Doc | null>;
  write: (version: Doc, translations: Doc) => Promise<Saved | null>;
}): Promise<{ saved: NonNullable<Saved>; change: TranslationChange } | null> {
  const defined = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const before = await read();
    if (!before) return null;
    const { set } = planTranslations({ kind, before, after: { ...before, ...defined }, posted, base });
    const saved = await write(asRead(before), set);
    if (!saved) continue;
    // Read off what was really stored: the model trims and defaults some fields.
    const { changed, settled } = planTranslations({ kind, before, after: { ...before, ...plain(saved), translations: before.translations }, posted, base });
    return { saved, change: { changed, settled } };
  }
  throw new SavedMeanwhileError();
}

/** What an edit made elsewhere did to the English of an item. */
export function changeBetween(kind: TranslationKind, before: Doc, after: unknown): TranslationChange {
  const { changed, settled } = planTranslations({ kind, before, after: plain(after) });
  return { changed, settled };
}

/** A new item: all of its English is due, except where staff typed the translation. */
export function changeOnCreate(kind: TranslationKind, created: unknown, typed: unknown): TranslationChange {
  const { changed, settled } = planTranslations({ kind, before: {}, after: plain(created), posted: typed ?? undefined, base: {} });
  return { changed, settled };
}
