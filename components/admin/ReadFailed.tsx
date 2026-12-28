'use client';

import { RefreshCw } from 'lucide-react';

/**
 * A staff screen whose data could not be read says so, in place of the list or form, and offers to
 * try again. An empty list, a zero or a blank form in its place would be believed, and a blank form
 * could be saved over the real one (#3343, 28 Dec 2026).
 */
export default function ReadFailed({ what, detail, onRetry, compact = false }: {
  /** As in "The special offers could not be loaded." */
  what: string;
  detail?: string | null;
  onRetry: () => void;
  /** One line beside a field, for a list a form needs. */
  compact?: boolean;
}) {
  const again = (
    <button
      type="button"
      onClick={onRetry}
      className={compact
        ? 'inline-flex items-center gap-1.5 font-semibold underline underline-offset-2'
        : 'mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800'}
    >
      <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
    </button>
  );
  if (compact) {
    return (
      <p role="alert" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-red-700">
        <span>{what} could not be loaded.</span>{again}
      </p>
    );
  }
  return (
    <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-6 py-10 text-center">
      <h3 className="text-lg font-semibold text-slate-900">{what} could not be loaded</h3>
      <p className="mt-2 text-sm text-slate-700">Nothing was changed or deleted.{detail ? ` (${detail})` : ''}</p>
      {again}
    </div>
  );
}
