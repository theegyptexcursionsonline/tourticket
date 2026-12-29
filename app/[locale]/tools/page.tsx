import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, BadgeCheck } from 'lucide-react';

import ToolIcon from '@/components/tools/ToolIcon';
import { ToolsFooter, ToolsHeader } from '@/components/tools/ToolsChrome';
import { ToolsCatalogStructuredData } from '@/components/tools/ToolsStructuredData';
import { metadataAlternates } from '@/lib/i18n/seoAlternates';
import { pageText } from '@/lib/i18n/pageText';
import { requireRouteLocale } from '@/lib/i18n/routeLocale';
import { fill } from '@/lib/i18n/fill';
import {
  AUTHORITY_PUBLIC_ORIGIN,
  OFFICIAL_TOOLS,
  STOREFRONT_TOOL_BRAND,
  customerToolHref,
} from '@/lib/tools/catalog';

interface ToolsIndexPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: ToolsIndexPageProps): Promise<Metadata> {
  const { locale } = await params;
  requireRouteLocale(locale);
  const text = await pageText(locale, 'tools');
  return {
    title: text.metaTitle,
    description: text.metaDescription,
    alternates: metadataAlternates(locale, '/tools'),
  };
}

export default async function ToolsIndexPage({ params }: ToolsIndexPageProps) {
  const { locale } = await params;
  requireRouteLocale(locale);
  const text = await pageText(locale, 'tools');
  const { name, logoUrl, accent } = STOREFRONT_TOOL_BRAND;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-800">
      <ToolsCatalogStructuredData locale={locale} text={text} />
      <ToolsHeader name={name} logoUrl={logoUrl} accent={accent} locale={locale} text={text} />

      <main className="flex-grow">
        <section aria-labelledby="tools-title" className="border-b border-slate-200 bg-white">
          <div className="container mx-auto max-w-6xl px-4 py-12 sm:py-16">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 rounded-full bg-orange-50 px-3 py-1.5 text-xs font-bold uppercase tracking-[0.14em] text-orange-700">
                <BadgeCheck aria-hidden="true" className="h-4 w-4" />
                {text.badge}
              </div>
              <h1 id="tools-title" className="mt-5 text-4xl font-extrabold tracking-tight text-slate-950 sm:text-5xl">
                {text.title}
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-7 text-slate-600 sm:text-lg">
                {fill(text.intro, { name })}
              </p>
            </div>
          </div>
        </section>

        <section aria-label={text.listLabel} className="container mx-auto max-w-6xl px-4 py-10 sm:py-12">
          <div role="list" className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {OFFICIAL_TOOLS.map((tool) => {
              const href = customerToolHref(locale, tool);
              const authorityHosted = href.startsWith(AUTHORITY_PUBLIC_ORIGIN);
              const words = text.list[tool.id];
              const DirectionIcon = authorityHosted ? ArrowUpRight : ArrowRight;

              return (
                <article role="listitem" key={tool.id} className="min-w-0">
                  <Link
                    href={href}
                    aria-label={fill(text.open, { name: words.name })}
                    data-tool-id={tool.id}
                    data-tool-surface={authorityHosted ? 'branded-authority' : 'native'}
                    className="group flex h-full min-w-0 items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-orange-200 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 focus-visible:ring-offset-2 sm:p-6"
                  >
                    <span
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
                      style={{ backgroundColor: `${accent}14`, color: accent }}
                    >
                      <ToolIcon name={tool.icon} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="text-xs font-bold uppercase tracking-[0.12em] text-slate-400">{text.categories[tool.category]}</span>
                      <span className="mt-1 block text-lg font-bold leading-6 text-slate-950">{words.name}</span>
                      <span className="mt-2 block text-sm leading-6 text-slate-600">{words.description}</span>
                      {authorityHosted && text.inEnglish ? (
                        <span className="mt-2 block text-xs font-semibold text-slate-500">{text.inEnglish}</span>
                      ) : null}
                    </span>
                    <DirectionIcon
                      aria-hidden="true"
                      className="mt-3 h-5 w-5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-focus-visible:translate-x-0.5 group-focus-visible:-translate-y-0.5"
                    />
                  </Link>
                </article>
              );
            })}
          </div>
        </section>
      </main>

      <ToolsFooter name={name} accent={accent} locale={locale} text={text} />
    </div>
  );
}
