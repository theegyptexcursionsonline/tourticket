import { randomUUID } from 'node:crypto';
import { after } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import ContentTranslationRun from '@/lib/models/ContentTranslationRun';
import { translatableLocales } from '@/lib/i18n/translationFields';
import { translateChanges } from '@/lib/i18n/autoTranslate';
import type { Pieces, TranslationChange } from '@/lib/i18n/translationMerge';

export type TranslationRunKind = 'tour' | 'destination';
export type TranslationRunStatus = { state: 'running' | 'done' | 'failed'; failedLocales: string[] };

// The server stops a request, and the work queued behind it, well inside this
// time. A run still open after it was cut off and will never report back.
export const TRANSLATION_RUN_LIMIT_MS = 60_000;

const keyOf = (kind: TranslationRunKind, id: string) => `${kind}:${id}`;

const isEmpty = (pieces: Pieces) => Object.values(pieces).every((list) => list.length === 0);
// Computed by the database, so two saves at once cannot lose each other's work.
const dueAfter = (add: Pieces, remove: Pieces) => ({
  due: Object.fromEntries(translatableLocales.map((locale) => [locale, {
    $setDifference: [
      { $setUnion: [{ $ifNull: [`$due.${locale}`, []] }, { $literal: add[locale] ?? [] }] },
      { $literal: remove[locale] ?? [] },
    ],
  }])),
});

/** Add the English of a save to what is waiting, and take off what staff wrote themselves. */
async function noteChange(kind: TranslationRunKind, id: string, { changed, settled }: TranslationChange): Promise<{ due: Pieces; busy: boolean }> {
  await dbConnect();
  const now = new Date();
  const run = await ContentTranslationRun.findOneAndUpdate(
    { _id: keyOf(kind, id) },
    [{ $set: {
      ...dueAfter(changed, settled),
      token: { $ifNull: ['$token', randomUUID()] },
      state: { $ifNull: ['$state', 'done'] },
      failedLocales: { $ifNull: ['$failedLocales', []] },
      startedAt: { $ifNull: ['$startedAt', { $literal: now }] },
    } }],
    { upsert: true, returnDocument: 'after', updatePipeline: true },
  ).lean();
  return {
    due: run?.due ?? changed,
    busy: run?.state === 'running' && now.getTime() - new Date(run.startedAt).getTime() < TRANSLATION_RUN_LIMIT_MS,
  };
}

async function startRun(kind: TranslationRunKind, id: string): Promise<string> {
  await dbConnect();
  const token = randomUUID();
  await ContentTranslationRun.updateOne(
    { _id: keyOf(kind, id) },
    { $set: { token, state: 'running', failedLocales: [], startedAt: new Date() } },
    { upsert: true },
  );
  return token;
}

/** Take finished pieces off the list, and report the outcome if this is still the latest run. */
async function finishRun(kind: TranslationRunKind, id: string, token: string, done: Pieces) {
  const run = await ContentTranslationRun.findOneAndUpdate(
    { _id: keyOf(kind, id) },
    [{ $set: dueAfter({}, done) }],
    { returnDocument: 'after', updatePipeline: true },
  ).lean();
  const failedLocales = translatableLocales.filter((locale) => (run?.due?.[locale] ?? []).length > 0);
  await settleRun(kind, id, token, failedLocales);
}

const settleRun = (kind: TranslationRunKind, id: string, token: string, failedLocales: string[]) => ContentTranslationRun.updateOne(
  { _id: keyOf(kind, id), token },
  { $set: { state: failedLocales.length > 0 ? 'failed' : 'done', failedLocales } },
);

/**
 * English was edited somewhere that does not translate. Remember it, so the
 * next save of the item includes it. Costs nothing and never fails the edit.
 */
export async function rememberChange(kind: TranslationRunKind, id: string, change: TranslationChange): Promise<void> {
  if (isEmpty(change.changed) && isEmpty(change.settled)) return;
  await noteChange(kind, id, change).catch((error) => console.error('Changed text could not be noted for translation:', error));
}

/**
 * Translate what a save made out of date, and keep the outcome for staff. Also
 * picks up pieces an earlier run could not finish. Nothing here can fail the
 * save: a problem with the record itself is only logged.
 */
export async function translateAfterSave(kind: TranslationRunKind, id: string, change: TranslationChange): Promise<void> {
  const fresh = !isEmpty(change.changed) || !isEmpty(change.settled);
  let token: string | null = null;
  let due = change.changed;
  try {
    const noted = await noteChange(kind, id, change);
    // Nothing new, and either nothing is waiting or a run is already on it.
    if (!fresh && (noted.busy || isEmpty(noted.due))) return;
    due = noted.due;
    token = await startRun(kind, id);
  } catch (error) {
    console.error('Translation run could not be recorded:', error);
  }
  if (isEmpty(due)) {
    if (token) await settleRun(kind, id, token, []).catch((error) => console.error('Translation outcome could not be recorded:', error));
    return;
  }
  const work = async () => {
    let done: Pieces = {};
    try {
      done = await translateChanges(kind, id, due);
    } catch (error) {
      console.error(`Auto-translate ${kind} failed:`, error);
    }
    if (token) {
      await finishRun(kind, id, token, done).catch((error) => console.error('Translation outcome could not be recorded:', error));
    }
  };
  try {
    // Keeps the server alive for the work; a bare promise can be frozen with the response.
    after(work);
  } catch {
    // Outside a request (scripts, unit tests) there is nothing to wait behind.
    void work();
  }
}

/** Outcome of a translation staff started themselves; replaces an earlier failure. */
export async function recordTranslationOutcome(kind: TranslationRunKind, id: string, failedLocales: string[]) {
  try {
    const token = await startRun(kind, id);
    // The languages that worked were translated whole, so nothing is waiting there.
    const whole = translatableLocales.filter((locale) => !failedLocales.includes(locale));
    await ContentTranslationRun.updateOne({ _id: keyOf(kind, id) }, { $set: Object.fromEntries(whole.map((locale) => [`due.${locale}`, []])) });
    await settleRun(kind, id, token, failedLocales);
  } catch (error) {
    console.error('Translation outcome could not be recorded:', error);
  }
}

/** The latest run of an item, or null when none was ever recorded. */
export async function readTranslationRun(kind: TranslationRunKind, id: string, now = Date.now()): Promise<TranslationRunStatus | null> {
  await dbConnect();
  const run = await ContentTranslationRun.findById(keyOf(kind, id)).lean();
  if (!run) return null;
  if (run.state === 'running' && now - new Date(run.startedAt).getTime() > TRANSLATION_RUN_LIMIT_MS) {
    return { state: 'failed', failedLocales: [...translatableLocales] };
  }
  return { state: run.state, failedLocales: run.failedLocales ?? [] };
}
