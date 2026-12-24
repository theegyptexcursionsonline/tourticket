import { normalizeTranslations, translatableLocales } from './translationFields';
import {
  contentShape,
  entriesOf,
  extractFields,
  pieceId,
  textOf,
  textsOf,
  type BlockSpec,
  type FieldValues,
  type TranslationKind,
} from './translationSource';

type Doc = Record<string, unknown>;
type Entry = Record<string, unknown>;
type Bucket = Record<string, unknown>;
/** Pieces of English (see `pieceId`) by language. */
export type Pieces = Record<string, string[]>;
export type TranslationChange = {
  /** English that is new or different, so its translation is out of date. */
  changed: Pieces;
  /** Pieces whose translation staff wrote in this same save. */
  settled: Pieces;
};
export type TranslationPlan = TranslationChange & { set: Record<string, unknown> };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const hasWords = (value: unknown): boolean => {
  if (typeof value === 'string') return value.trim().length > 0;
  return Boolean(value) && typeof value === 'object' && Object.values(value as object).some(hasWords);
};
const asBucket = (value: unknown): Bucket => (value && typeof value === 'object' && !Array.isArray(value) ? value as Bucket : {});

type Origin = { from: number; same: boolean };

/**
 * Where each item of a list was before the save. The same words keep their
 * translation wherever they moved to. Different words in the same place are
 * read as an edit of what stood there, unless other items shifted around them.
 */
function originsOfItems(before: string[], now: string[]): Origin[] {
  const used = new Set<number>();
  const origins: Origin[] = now.map((text, i) => {
    if (!text || before[i] !== text) return { from: -1, same: false };
    used.add(i);
    return { from: i, same: true };
  });
  now.forEach((text, i) => {
    if (!text || origins[i].same) return;
    let from = before.findIndex((old, j) => old === text && !used.has(j));
    if (from < 0) from = before.indexOf(text);
    if (from >= 0) { used.add(from); origins[i] = { from, same: true }; }
  });
  return pairEdits(origins, used, before.length);
}

function pairEdits(origins: Origin[], used: Set<number>, lengthBefore: number): Origin[] {
  let inPlace = true;
  return origins.map((origin, i) => {
    const next = origin.from >= 0 || used.has(i) || i >= lengthBefore || !(inPlace || origins.length === lengthBefore)
      ? origin
      : { from: i, same: false };
    if (next.from !== i) inPlace = false;
    return next;
  });
}

const wordsOf = (entry: Entry, spec: BlockSpec) =>
  JSON.stringify([...spec.fields.map((field) => textOf(entry[field])), ...(spec.lists ?? []).map((list) => textsOf(entry[list]))]);

/** The same question for blocks (itinerary stops, questions): returns the old position, or -1. */
function originsOfEntries(before: Entry[], now: Entry[], spec: BlockSpec): number[] {
  if (spec.matchKey) {
    const key = spec.matchKey;
    return now.map((entry) => before.findIndex((old) => textOf(old[key]) !== '' && textOf(old[key]) === textOf(entry[key])));
  }
  const used = new Set<number>();
  const origins = now.map(() => -1);
  const pass = (matches: (old: Entry, entry: Entry) => boolean, samePlaceOnly = false) => {
    for (const nearby of samePlaceOnly ? [true] : [true, false]) {
      now.forEach((entry, i) => {
        if (origins[i] >= 0) return;
        const from = nearby
          ? (before[i] && !used.has(i) && matches(before[i], entry) ? i : -1)
          : before.findIndex((old, j) => !used.has(j) && matches(old, entry));
        if (from >= 0) { used.add(from); origins[i] = from; }
      });
    }
  };
  const [name] = spec.fields;
  pass((old, entry) => wordsOf(old, spec) === wordsOf(entry, spec));
  pass((old, entry) => textOf(old[name]) !== '' && textOf(old[name]) === textOf(entry[name]));
  pass((old, entry) => spec.fields.some((field) => textOf(old[field]) !== '' && textOf(old[field]) === textOf(entry[field])), true);
  return pairEdits(origins.map((from) => ({ from, same: false })), used, before.length).map(({ from }) => from);
}

/** What staff typed, or null when the form only sent back what it had loaded. */
type Typed = { posted: unknown; base: unknown; stored: unknown; hasBase: boolean };

const typedText = ({ posted, base, stored, hasBase }: Typed): string | null => {
  if (posted === undefined && !hasBase) return null;
  const text = textOf(posted);
  return text === textOf(hasBase ? base : stored) || text === textOf(stored) ? null : text;
};
const typedList = ({ posted, base, stored, hasBase }: Typed): { list: string[]; loaded: string[] } | null => {
  if (posted === undefined && !hasBase) return null;
  const list = textsOf(posted);
  const loaded = textsOf(hasBase ? base : stored);
  return same(list, loaded) || same(list, textsOf(stored)) ? null : { list, loaded };
};

/** Collects, for one language, what became out of date and what staff settled. */
class Tally {
  changed = new Set<string>();
  settled = new Set<string>();
  outdated(path: string, text: string) { if (text) this.changed.add(pieceId(path, text)); }
  written(path: string, text: string) { if (text) this.settled.add(pieceId(path, text)); }
  isOutdated(path: string, text: string) { return this.changed.has(pieceId(path, text)); }
  result() { return { changed: [...this.changed].filter((id) => !this.settled.has(id)), settled: [...this.settled] }; }
}

function mergeText(path: string, before: string, now: string, stored: unknown, typed: Typed, tally: Tally): unknown {
  if (now && now !== before) tally.outdated(path, now);
  const words = typedText(typed);
  if (words !== null) {
    if (words) tally.written(path, now);
    return words;
  }
  return !now && before ? '' : stored;
}

function mergeItems(path: string, before: string[], now: string[], stored: unknown, tally: Tally, writtenAt: Set<number> = new Set()): unknown {
  if (same(before, now)) {
    writtenAt.forEach((i) => tally.written(path, now[i]));
    return stored;
  }
  if (!now.some(Boolean)) return [];
  const words = textsOf(stored);
  if (words.length === 0 || words.length !== before.length) {
    // Nothing says which translated line belongs to which English line.
    now.forEach((text) => tally.outdated(path, text));
    return stored;
  }
  return originsOfItems(before, now).map(({ from, same: unchanged }, i) => {
    if (!now[i]) return '';
    if (!unchanged) tally.outdated(path, now[i]);
    if (from >= 0 && writtenAt.has(from) && words[from]) tally.written(path, now[i]);
    // A whole list replaces the English one, so a new line shows English until it is translated.
    return (from >= 0 && words[from]) || now[i];
  });
}

function mergeList(path: string, before: string[], now: string[], stored: unknown, typed: Typed, tally: Tally): unknown {
  const input = typedList(typed);
  if (!input) return mergeItems(path, before, now, stored, tally);
  const { list, loaded } = input;
  const differs = list.map((text, i) => text !== loaded[i]);
  if (!list.some(Boolean)) {
    if (!same(before, now)) now.forEach((text) => tally.outdated(path, text));
    return [];
  }
  if (list.length === now.length && same([...list].sort(), [...loaded].sort())) {
    // Staff only put the lines in a new order, to match the English.
    mergeItems(path, before, now, stored, tally);
    return list;
  }
  if (list.length === loaded.length && list.length === before.length) {
    const words = textsOf(stored);
    const current = list.map((text, i) => (differs[i] || words.length !== list.length ? text : words[i]));
    return mergeItems(path, before, now, current, tally, new Set(list.flatMap((_, i) => (differs[i] ? [i] : []))));
  }
  const merged = textsOf(mergeItems(path, before, now, stored, tally));
  if (list.length !== now.length) {
    now.forEach((text) => tally.written(path, text));
    return list;
  }
  return list.map((text, i) => {
    if (!differs[i] && merged.length === now.length) return merged[i];
    if (differs[i] && text) tally.written(path, now[i]);
    return text;
  });
}

const entryFor = (entries: Entry[], spec: BlockSpec, english: Entry, i: number): Entry | undefined =>
  (spec.matchKey ? entries.find((entry) => textOf(entry[spec.matchKey!]) === textOf(english[spec.matchKey!])) : entries[i]);

function mergeEntries(spec: BlockSpec, before: Entry[], now: Entry[], typed: Typed, tally: Tally): unknown {
  const stored = entriesOf(typed.stored);
  const posted = entriesOf(typed.posted);
  const loaded = entriesOf(typed.base);
  const origins = originsOfEntries(before, now, spec);

  const merged = now.map((english, i) => {
    const old = before[origins[i]] ?? {};
    const kept = origins[i] < 0 ? undefined : entryFor(stored, spec, english, origins[i]);
    const entry: Entry = { ...kept };
    if (spec.matchKey) entry[spec.matchKey] = english[spec.matchKey];
    const typedIn = (field: string): Typed => ({
      // A language staff never opened is missing from the form, not cleared.
      posted: typed.posted === undefined && !typed.hasBase ? undefined : entryFor(posted, spec, english, i)?.[field],
      base: entryFor(loaded, spec, english, i)?.[field],
      stored: entryFor(stored, spec, english, i)?.[field],
      hasBase: typed.hasBase,
    });

    for (const field of spec.fields) {
      const path = `${spec.key}.${field}`;
      const text = textOf(english[field]);
      // The same words elsewhere in the block were already translated once.
      const twin = text && text !== textOf(old[field]) ? before.findIndex((other) => textOf(other[field]) === text) : -1;
      const known = twin < 0 ? '' : textOf(entryFor(stored, spec, before[twin], twin)?.[field]);
      const value = mergeText(path, known ? text : textOf(old[field]), text, known || entry[field], typedIn(field), tally);
      if (hasWords(value) || field in entry) entry[field] = value;
    }
    for (const list of spec.lists ?? []) {
      const path = `${spec.key}.${list}`;
      const lines = textsOf(english[list]);
      const input = typedList(typedIn(list));
      let value: unknown = mergeItems(path, textsOf(old[list]), lines, entry[list], tally);
      if (input) {
        value = input.list;
        if (input.list.some(Boolean)) lines.forEach((text) => tally.written(path, text));
      }
      // An empty list would hide the English one.
      if (hasWords(value)) entry[list] = value; else delete entry[list];
    }
    return entry;
  });

  const readable = (entry: Entry) => hasWords(spec.matchKey ? { ...entry, [spec.matchKey]: '' } : entry);
  const useful = spec.matchKey ? merged.filter(readable) : merged;
  return useful.some(readable) ? useful : [];
}

/**
 * Work out what a save means for the translations. English that did not change
 * keeps its translation, words staff corrected by hand included. English that
 * did change keeps its old translation for now and is listed as `changed`.
 *
 * `base` is what the form had loaded. Without it, a form left open while a
 * translation finished would look as if staff had typed the older words again.
 */
export function planTranslations({ kind, before, after, posted, base }: {
  kind: TranslationKind; before: Doc; after: Doc; posted?: unknown; base?: unknown;
}): TranslationPlan {
  const { fields, blocks } = contentShape[kind];
  const stored = normalizeTranslations(before.translations);
  const sent = normalizeTranslations(posted);
  const loaded = normalizeTranslations(base);
  const hasBase = posted !== undefined && base !== undefined && base !== null && typeof base === 'object';
  const plan: TranslationPlan = { set: {}, changed: {}, settled: {} };
  const now = extractFields(after, fields);
  const writes: Record<string, unknown>[] = [];

  for (const locale of new Set([...translatableLocales, ...Object.keys(sent)])) {
    if (!/^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(locale)) continue;
    const bucket = asBucket(stored[locale]);
    const sentBucket = asBucket(sent[locale]);
    const loadedBucket = asBucket(loaded[locale]);
    const next: Bucket = {};
    const typedFor = (key: string): Typed => ({ posted: sentBucket[key], base: loadedBucket[key], stored: bucket[key], hasBase });

    if ((translatableLocales as readonly string[]).includes(locale)) {
      const tally = new Tally();
      // A language with nothing stored was never translated: all of it is due.
      const source = hasWords(bucket) ? before : {};
      const old = extractFields(source, fields);
      for (const { key, type } of fields) {
        const value = type === 'array'
          ? mergeList(key, textsOf(old[key]), textsOf(now[key]), bucket[key], typedFor(key), tally)
          : mergeText(key, textOf(old[key]), textOf(now[key]), bucket[key], typedFor(key), tally);
        if (hasWords(value) || key in bucket) next[key] = value;
      }
      for (const spec of blocks) {
        const value = mergeEntries(spec, entriesOf(source[spec.key]), entriesOf(after[spec.key]), typedFor(spec.key), tally);
        if (hasWords(value) || key(spec) in bucket) next[spec.key] = value;
      }
      const { changed, settled } = tally.result();
      if (changed.length > 0) plan.changed[locale] = changed;
      if (settled.length > 0) plan.settled[locale] = settled;
    }
    const managed = new Set((translatableLocales as readonly string[]).includes(locale)
      ? [...fields.map((field) => field.key), ...blocks.map(key)] : []);
    for (const extra of Object.keys(sentBucket)) {
      if (!managed.has(extra) && /^\w+$/.test(extra) && !same(sentBucket[extra], (hasBase ? loadedBucket : bucket)[extra])) next[extra] = sentBucket[extra];
    }

    const updates = Object.entries(next).filter(([name, value]) => !same(value, bucket[name]));
    if (updates.length === 0) continue;
    writes.push(fieldUpdates(before, locale, Object.fromEntries(updates)));
  }
  plan.set = joinUpdates(writes);
  return plan;
}

/**
 * One update per field, so nothing beside it is touched. A path cannot be
 * written below a stored null, which some older items hold.
 */
export function fieldUpdates(doc: Doc, locale: string, fields: Bucket): Record<string, unknown> {
  if (doc.translations === null) return { translations: { [locale]: fields } };
  if ((doc.translations as Doc | undefined)?.[locale] === null) return { [`translations.${locale}`]: fields };
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [`translations.${locale}.${name}`, value]));
}

/** Put the updates of every language into one write. */
export function joinUpdates(all: Record<string, unknown>[]): Record<string, unknown> {
  const whole = all.filter((update) => 'translations' in update).map((update) => update.translations as Bucket);
  return { ...Object.assign({}, ...all), ...(whole.length > 0 ? { translations: Object.assign({}, ...whole) } : {}) };
}

const key = (spec: BlockSpec) => spec.key;

export type TranslationRequest = {
  fields: FieldValues;
  blocks: Record<string, Entry[]>;
  /** Match a provider's answer back to the pieces that were asked for. */
  read: (answer: Record<string, unknown>) => Map<string, string>;
};

/** Only the outstanding pieces of an item, in the shape the translator already takes. */
export function requestFor(kind: TranslationKind, doc: Doc, wanted: Set<string>): TranslationRequest {
  const { fields: defs, blocks: specs } = contentShape[kind];
  const source = extractFields(doc, defs);
  const fields: FieldValues = {};
  const blocks: Record<string, Entry[]> = {};
  const due = (path: string, lines: string[]) => [...new Set(lines)].filter((text) => text && wanted.has(pieceId(path, text)));

  for (const def of defs) {
    const value = source[def.key];
    const lines = due(def.key, typeof value === 'string' ? [textOf(value)] : textsOf(value));
    if (lines.length > 0) fields[def.key] = typeof value === 'string' ? lines[0] : lines;
  }
  for (const spec of specs) {
    const entries = entriesOf(doc[spec.key]).flatMap((english) => {
      const entry: Entry = {};
      for (const field of spec.fields) {
        const [text] = due(`${spec.key}.${field}`, [textOf(english[field])]);
        if (text) entry[field] = text;
      }
      for (const list of spec.lists ?? []) {
        const lines = due(`${spec.key}.${list}`, textsOf(english[list]));
        if (lines.length > 0) entry[list] = lines;
      }
      if (Object.keys(entry).length === 0) return [];
      return [spec.matchKey ? { [spec.matchKey]: english[spec.matchKey], ...entry } : entry];
    });
    if (entries.length > 0) blocks[spec.key] = entries;
  }

  const read = (answer: Record<string, unknown>) => {
    const found = new Map<string, string>();
    const take = (path: string, asked: unknown, got: unknown) => {
      if (typeof asked === 'string') {
        if (textOf(got)) found.set(pieceId(path, asked), textOf(got));
        return;
      }
      // A list of another length cannot be matched line by line.
      const [from, to] = [textsOf(asked), textsOf(got)];
      if (from.length === to.length) from.forEach((text, i) => { if (to[i]) found.set(pieceId(path, text), to[i]); });
    };
    for (const [name, asked] of Object.entries(fields)) take(name, asked, answer[name]);
    for (const spec of specs) {
      const asked = blocks[spec.key];
      const got = entriesOf(answer[spec.key]);
      if (!asked || got.length !== asked.length) continue;
      asked.forEach((entry, i) => [...spec.fields, ...(spec.lists ?? [])].forEach((field) => {
        if (field in entry) take(`${spec.key}.${field}`, entry[field], got[i][field]);
      }));
    }
    return found;
  };
  return { fields, blocks, read };
}

/** Walk every piece of English beside its stored translation, in one language. */
function storedWords(kind: TranslationKind, doc: Doc, locale: string) {
  const { fields, blocks } = contentShape[kind];
  const bucket = asBucket(normalizeTranslations(doc.translations)[locale]);
  const source = extractFields(doc, fields);
  const texts = new Map<string, string>();
  const lists = new Map<string, string[]>();
  const present = new Set<string>();
  const note = (path: string, text: string, words: string) => {
    if (!text) return;
    const id = pieceId(path, text);
    present.add(id);
    if (!texts.has(id)) texts.set(id, words);
  };
  const noteList = (path: string, lines: string[], value: unknown) => {
    const words = textsOf(value);
    lists.set(pieceId(path, lines.join('\n')), words);
    lines.forEach((text, i) => note(path, text, words.length === lines.length ? words[i] : ''));
  };
  for (const def of fields) {
    if (def.type === 'array') noteList(def.key, textsOf(source[def.key]), bucket[def.key]);
    else note(def.key, textOf(source[def.key]), textOf(bucket[def.key]));
  }
  for (const spec of blocks) {
    const stored = entriesOf(bucket[spec.key]);
    entriesOf(doc[spec.key]).forEach((english, i) => {
      const entry = entryFor(stored, spec, english, i) ?? {};
      for (const field of spec.fields) note(`${spec.key}.${field}`, textOf(english[field]), textOf(entry[field]));
      for (const list of spec.lists ?? []) noteList(`${spec.key}.${list}`, textsOf(english[list]), entry[list]);
    });
  }
  return { bucket, source, texts, lists, present };
}

/**
 * Put finished translations into the item as it is now, which may have been
 * saved again since `seen` was read. A piece whose English is gone is skipped,
 * and so is one somebody else has filled in or reworded meanwhile.
 */
export function placeTranslations(kind: TranslationKind, seen: Doc, current: Doc, locale: string, wanted: string[], found: Map<string, string>) {
  const { fields, blocks } = contentShape[kind];
  const was = storedWords(kind, seen, locale);
  const is = storedWords(kind, current, locale);
  const done = new Set(wanted.filter((id) => found.has(id) || !is.present.has(id)));
  const next: Bucket = {};

  const placeList = (path: string, lines: string[], value: unknown): string[] | null => {
    const ids = lines.map((text) => (text ? pieceId(path, text) : ''));
    if (!ids.some((id) => found.has(id))) return null;
    const words = textsOf(value);
    const untouched = same(words, was.lists.get(pieceId(path, lines.join('\n'))) ?? []);
    if (words.length === lines.length) {
      return words.map((text, i) => (found.has(ids[i]) && (untouched || text === was.texts.get(ids[i])) ? found.get(ids[i])! : text));
    }
    if (!untouched) return null;
    if (ids.every((id) => !id || found.has(id))) return ids.map((id) => found.get(id) ?? '');
    // Part of a list that cannot be lined up: leave it whole, and still due.
    ids.forEach((id) => done.delete(id));
    return null;
  };

  for (const def of fields) {
    if (def.type === 'array') {
      const list = placeList(def.key, textsOf(is.source[def.key]), is.bucket[def.key]);
      if (list) next[def.key] = list;
    } else {
      const id = pieceId(def.key, textOf(is.source[def.key]));
      if (found.has(id) && textOf(is.bucket[def.key]) === (was.texts.get(id) ?? '')) next[def.key] = found.get(id);
    }
  }
  for (const spec of blocks) {
    const stored = entriesOf(is.bucket[spec.key]);
    const english = entriesOf(current[spec.key]);
    let touched = false;
    const placed = english.map((source, i) => {
      const entry: Entry = { ...entryFor(stored, spec, source, i) };
      if (spec.matchKey) entry[spec.matchKey] = source[spec.matchKey];
      for (const field of spec.fields) {
        const id = pieceId(`${spec.key}.${field}`, textOf(source[field]));
        if (found.has(id) && textOf(entry[field]) === (was.texts.get(id) ?? '')) { entry[field] = found.get(id); touched = true; }
      }
      for (const list of spec.lists ?? []) {
        const words = placeList(`${spec.key}.${list}`, textsOf(source[list]), entry[list]);
        if (words) { entry[list] = words; touched = true; }
      }
      return entry;
    });
    if (touched) next[spec.key] = spec.matchKey ? placed.filter((entry) => hasWords({ ...entry, [spec.matchKey!]: '' })) : placed;
  }
  return { next, done: [...done] };
}
