import { randomUUID } from 'node:crypto';
import { after } from 'next/server';
import dbConnect from '@/lib/dbConnect';
import ContentTranslationRun from '@/lib/models/ContentTranslationRun';
import { translatableLocales } from '@/lib/i18n/translationFields';

export type TranslationRunKind = 'tour' | 'destination';
export type TranslationRunStatus = { state: 'running' | 'done' | 'failed'; failedLocales: string[] };

// The server stops a request, and the work queued behind it, well inside this
// time. A run still open after it was cut off and will never report back.
export const TRANSLATION_RUN_LIMIT_MS = 60_000;

const keyOf = (kind: TranslationRunKind, id: string) => `${kind}:${id}`;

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

async function finishRun(kind: TranslationRunKind, id: string, token: string, failedLocales: string[]) {
  await ContentTranslationRun.updateOne(
    { _id: keyOf(kind, id), token },
    { $set: { state: failedLocales.length > 0 ? 'failed' : 'done', failedLocales } },
  );
}

/**
 * Translate after a save has succeeded, and keep the outcome for staff.
 * `translate` resolves with the languages it could not do. Nothing here can
 * fail the save: a problem with the record itself is only logged.
 */
export async function translateAfterSave(
  kind: TranslationRunKind,
  id: string,
  translate: () => Promise<string[] | void>,
): Promise<void> {
  const token = await startRun(kind, id).catch((error) => {
    console.error('Translation run could not be recorded:', error);
    return null;
  });
  const work = async () => {
    let failed: string[];
    try {
      failed = (await translate()) ?? [];
    } catch (error) {
      console.error(`Auto-translate ${kind} failed:`, error);
      failed = [...translatableLocales];
    }
    if (token) {
      await finishRun(kind, id, token, failed).catch((error) => console.error('Translation outcome could not be recorded:', error));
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
    await finishRun(kind, id, token, failedLocales);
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
