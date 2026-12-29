'use client';

// components/tools/VisaChecker.tsx
// Egypt visa checker: pick a nationality, get entry guidance (requirement, fee, steps). The
// reviewed list and fee come from the central tools service, read on the server.

import React, { useState } from 'react';
import { CheckCircle2, AlertCircle, ExternalLink } from 'lucide-react';
import { checkVisa, OFFICIAL_URL, type Nationality } from '@/lib/tools/visa';
import { fill } from '@/lib/i18n/fill';
import type { PageTexts } from '@/lib/i18n/pageText';

export default function VisaChecker({
  nationalities,
  evisaCost,
  text,
  freeTool,
  accent = '#E05D1A',
}: {
  nationalities: Nationality[];
  evisaCost: number;
  text: PageTexts['visa'];
  freeTool: string;
  accent?: string;
}) {
  const [slug, setSlug] = useState('');
  const category = slug ? checkVisa(slug, nationalities) : null;
  const words = category ? text.results[category] : null;
  const ok = category === 'evisa_or_arrival';

  const selectCls =
    'w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm font-medium text-gray-800 outline-none focus:border-gray-400';

  return (
    <div className="bg-white border border-gray-200 rounded-2xl shadow-[0_18px_50px_-20px_rgba(20,24,40,0.25)] overflow-hidden w-full max-w-md">
      {/* header */}
      <div className="px-6 pt-5 pb-4 text-white" style={{ backgroundColor: '#4F4D4F' }}>
        <span
          className="inline-block text-[10px] font-bold tracking-[0.12em] uppercase rounded-full px-2.5 py-1"
          style={{ color: '#fff', backgroundColor: 'rgba(255,255,255,0.16)' }}
        >
          {freeTool}
        </span>
        <h2 className="text-lg font-bold mt-2 tracking-tight">{text.question}</h2>
        <p className="text-xs mt-1 text-white/70">{text.pick}</p>
      </div>

      {/* input */}
      <div className="px-6 pt-5">
        <label className="block text-[10.5px] font-semibold text-gray-500 uppercase tracking-wider mb-1.5" htmlFor="nat">
          {text.nationality}
        </label>
        <select id="nat" className={selectCls} value={slug} onChange={(e) => setSlug(e.target.value)}>
          <option value="">{text.select}</option>
          {nationalities.map((n) => (
            <option key={n.slug} value={n.slug}>{n.name}</option>
          ))}
          <option value="__other">{text.unlisted}</option>
        </select>
      </div>

      {/* result */}
      {words && (
        <div className="px-6 pt-5 pb-6">
          <div className="border border-gray-200 rounded-xl p-4">
            <span
              className="inline-flex items-center gap-1.5 text-[13px] font-bold px-3 py-1.5 rounded-full"
              style={
                ok
                  ? { color: '#1f8f5f', backgroundColor: '#e9f6f0' }
                  : { color: '#b06a12', backgroundColor: '#fdf3e3' }
              }
            >
              {ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              {ok ? text.badgeEvisa : text.badgeCheck}
            </span>

            <div className="text-xl font-extrabold text-gray-900 mt-3 tracking-tight">{words.requirement}</div>
            <div className="text-sm text-gray-600">{fill(text.citizens, { country: nationalities.find((entry) => entry.slug === slug)?.name ?? text.yourCountry })}</div>

            {ok && (
              <div className="flex flex-wrap gap-x-6 gap-y-2 my-3 py-3 border-y border-gray-100">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-gray-400 font-semibold">{text.cost}</div>
                  <div className="text-base font-bold text-gray-700">${evisaCost}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-gray-400 font-semibold">{text.entry}</div>
                  <div className="text-[13px] font-bold pt-0.5 text-gray-700">{text.results.evisa_or_arrival.entries}</div>
                </div>
              </div>
            )}

            <ol className="list-decimal ps-5 space-y-1.5 mt-2 text-sm text-gray-700">
              {words.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>

            <a
              href={OFFICIAL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 mt-3 text-sm font-bold"
              style={{ color: accent }}
            >
              {text.portal} <ExternalLink className="w-3.5 h-3.5" />
            </a>

            <p className="mt-3 text-xs text-gray-400 leading-relaxed">{text.disclaimer}</p>
          </div>
        </div>
      )}
    </div>
  );
}
