'use client';

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle } from 'lucide-react';
import { localeNames } from '@/lib/i18n/translationFields';

type Kind = 'tour' | 'destination';
type Run = { state: 'running' | 'done' | 'failed'; failedLocales: string[] } | null;

const CHANGED = 'translation-run-changed';
const CHECK_EVERY_MS = 4_000;
// A little past the time after which the server itself calls a run unfinished.
const GIVE_UP_AFTER_MS = 80_000;

const listed = (locales: string[]) =>
  new Intl.ListFormat('en', { type: 'conjunction' }).format(locales.map((locale) => localeNames[locale] || locale));

const failedFor = (kind: Kind, failedLocales: string[]) =>
  `The ${kind} is saved, but automatic translation did not finish for ${listed(failedLocales)}.`;
const NEXT_STEP = 'Open the Translations tab, type the text there and save, or press Auto Translate, which redoes every text, corrected ones included.';

async function readRun(kind: Kind, id: string): Promise<Run> {
  const response = await fetch(`/api/admin/translate/status?modelType=${kind}&id=${encodeURIComponent(id)}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('Translation status unavailable');
  return (await response.json()).data ?? null;
}

/** Tell open notices to look again, e.g. after staff pressed Auto Translate. */
export const translationRunChanged = () => window.dispatchEvent(new Event(CHANGED));

// The shared toaster gives every message its own dismiss button.
const showMessage = (id: string, title: string, message: string) =>
  toast(`${title}\n${message}`, { id: `translation-${id}`, duration: Infinity, icon: <AlertTriangle className="h-5 w-5 text-amber-600" /> });

const watching = new Map<string, number>();

/**
 * Follow the translation that starts after a save and tell staff if it does not
 * finish. Lives outside the editor, so it still reports after they move on to
 * another admin page. The message stays until it is dismissed.
 */
export async function watchTranslation(kind: Kind, id: string, name: string) {
  const turn = (watching.get(id) ?? 0) + 1;
  watching.set(id, turn);
  toast.dismiss(`translation-${id}`);
  const until = Date.now() + GIVE_UP_AFTER_MS;
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
    if (watching.get(id) !== turn) return; // saved again: the newer watch reports
    let run: Run;
    try { run = await readRun(kind, id); } catch { continue; }
    if (run?.state === 'running') continue;
    translationRunChanged();
    if (run?.state === 'failed') showMessage(id, name, `${failedFor(kind, run.failedLocales)} Open its Translations tab to put it right.`);
    if (run) return;
  }
  showMessage(id, name, `The ${kind} is saved, but we could not confirm its automatic translation. Check its Translations tab.`);
}

/** Shown in the editor for as long as the latest translation is unfinished. */
export default function TranslationRunNotice({ modelType, entityId }: { modelType: Kind; entityId?: string }) {
  const [failed, setFailed] = useState<{ id: string; locales: string[] } | null>(null);
  const load = useCallback(async () => {
    if (!entityId) return;
    try {
      const run = await readRun(modelType, entityId);
      setFailed(run?.state === 'failed' ? { id: entityId, locales: run.failedLocales } : null);
    } catch {
      // The editor works without this; keep whatever was last known.
    }
  }, [entityId, modelType]);

  useEffect(() => {
    void Promise.resolve().then(load);
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, [load]);

  if (!failed || failed.id !== entityId) return null;
  return (
    <div role="status" className="mb-6 flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
      <p>{failedFor(modelType, failed.locales)} Until then visitors see the earlier translation, or English where there is none. {NEXT_STEP}</p>
    </div>
  );
}
