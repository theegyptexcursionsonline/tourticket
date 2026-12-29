import React from 'react';
import { Metadata } from 'next';
import { headers } from 'next/headers';
import { Globe, MousePointerClick, ShieldCheck } from 'lucide-react';

import { ToolsHeader, ToolsFooter } from '@/components/tools/ToolsChrome';
import VisaChecker from '@/components/tools/VisaChecker';
import EmbedCode from '@/components/tools/EmbedCode';
import { getVisaConfig, nationalitiesIn } from '@/lib/tools/visa';
import { metadataAlternates } from '@/lib/i18n/seoAlternates';
import { pageText } from '@/lib/i18n/pageText';
import { requireRouteLocale } from '@/lib/i18n/routeLocale';

export const dynamic = 'force-dynamic';

const ACCENT = '#E05D1A';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  requireRouteLocale(locale);
  const text = await pageText(locale, 'visa');
  return {
    title: text.metaTitle,
    description: text.metaDescription,
    openGraph: {
      title: text.ogTitle,
      description: text.ogDescription,
      type: 'website',
      siteName: 'Egypt Excursions Online',
    },
    alternates: metadataAlternates(locale, '/tools/visa-checker'),
  };
}

export default async function VisaCheckerPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  requireRouteLocale(locale);
  const [text, chrome, embed] = await Promise.all([pageText(locale, 'visa'), pageText(locale, 'tools'), pageText(locale, 'embed')]);
  const h = await headers();
  const host = (h.get('x-forwarded-host') || h.get('host') || 'egypt-excursionsonline.com').split(',')[0].split(':')[0];
  const config = await getVisaConfig(host);

  return (
    <div className="bg-slate-50 text-slate-800 min-h-screen flex flex-col">
      <ToolsHeader name="Egypt Excursions Online" logoUrl="/EEO-mark.png" accent={ACCENT} locale={locale} text={chrome} />

      <main className="flex-grow">
        <div className="container mx-auto px-4 py-12">
          <div className="max-w-2xl mx-auto text-center">
            <h1 className="text-4xl font-extrabold text-slate-900">{text.title}</h1>
            <p className="text-lg text-slate-600 mt-3">
              {text.intro}
            </p>
          </div>

          {/* the widget */}
          <div className="flex justify-center mt-10">
            <div className="flex flex-col items-center">
              <VisaChecker nationalities={nationalitiesIn(config.nationalities, locale)} evisaCost={config.evisaCost} text={text} freeTool={chrome.freeTool} accent={ACCENT} />
              <p className="text-xs text-slate-500 mt-3 text-center">
                ⚡ {chrome.freeToolBy}{' '}
                {config.links.map((l, i) => (
                  <React.Fragment key={l.url}>
                    {i > 0 && ' · '}
                    <a href={l.url} className="font-semibold underline decoration-2 underline-offset-2" style={{ color: ACCENT }}>
                      {l.name}
                    </a>
                  </React.Fragment>
                ))}
              </p>
            </div>
          </div>

          {/* embed it */}
          <div className="max-w-3xl mx-auto mt-14">
            <EmbedCode
              accent={ACCENT}
              text={embed}
              snippet={`<iframe src="${config.embedSrc}" title="Egypt Visa Checker" width="100%" height="560" style="border:0;max-width:560px" loading="lazy"></iframe>`}
            />
          </div>

          {/* why embed it */}
          <div className="max-w-3xl mx-auto mt-10 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <Globe className="w-5 h-5 mb-2.5" style={{ color: ACCENT }} />
              <h3 className="font-bold text-slate-900 text-sm">{embed.why1Title}</h3>
              <p className="text-sm text-slate-600 mt-1">
                {embed.why1Text}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <MousePointerClick className="w-5 h-5 mb-2.5" style={{ color: ACCENT }} />
              <h3 className="font-bold text-slate-900 text-sm">{text.why2Title}</h3>
              <p className="text-sm text-slate-600 mt-1">
                {text.why2Text}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <ShieldCheck className="w-5 h-5 mb-2.5" style={{ color: ACCENT }} />
              <h3 className="font-bold text-slate-900 text-sm">{text.why3Title}</h3>
              <p className="text-sm text-slate-600 mt-1">
                {text.why3Text}
              </p>
            </div>
          </div>
        </div>
      </main>

      <ToolsFooter name="Egypt Excursions Online" accent={ACCENT} locale={locale} text={chrome} />
    </div>
  );
}
