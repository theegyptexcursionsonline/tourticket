'use client';

import { useEffect } from 'react';
import Script from 'next/script';
import { useTranslations } from 'next-intl';

export default function Reviews({
  elfsightAppId = '0fea9001-da59-4955-b598-76327377c50c',
}: {
  elfsightAppId?: string;
}) {
  const t = useTranslations('reviews');

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    const tryInit = () => {
      try {
        if (typeof w?.elfsightInit === 'function') {
          w.elfsightInit();
        } else if (w?.Elf && typeof w.Elf.init === 'function') {
          w.Elf.init();
        }
      } catch {
        // ignore
      }
    };
    tryInit();
    const timer = setTimeout(tryInit, 800);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      <Script
        src="https://elfsightcdn.com/platform.js"
        strategy="afterInteractive"
      />

      <section className="bg-gray-50 py-12 sm:py-16 md:py-20">
        <div className="container mx-auto px-4">
          {/* Heading */}
          <div className="mb-8 sm:mb-10 text-center">
            <h2 className="text-2xl sm:text-3xl font-bold text-gray-800 mb-2">
              {t('title')}
            </h2>
            <p className="text-sm sm:text-base text-gray-600">
              {t('subtitle')}
            </p>
          </div>

          {/* The review service's own widget: only reviews guests really left */}
          <div className="w-full">
            <div
              className={`elfsight-app-${elfsightAppId}`}
              data-elfsight-app-lazy
              style={{ width: '100%' }}
            />
          </div>
        </div>
      </section>
    </>
  );
}
