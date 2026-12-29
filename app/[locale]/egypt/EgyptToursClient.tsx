// app/egypt/EgyptToursClient.tsx
'use client';

import React from 'react';
import { useLocale } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import BookingSidebar from '@/components/BookingSidebar';
import TourCard from '@/components/shared/TourCard';
import { useTripPanel } from '@/hooks/useTripPanel';
import type { PageTexts } from '@/lib/i18n/pageText';
import type { Tour } from '@/types';

/** The site's own trip card, so price, score and wording follow the same rules as on every list. */
export default function EgyptToursClient({ tours, text }: { tours: Tour[]; text: PageTexts['egypt'] }) {
  const panel = useTripPanel<Tour>(useLocale());

  if (tours.length === 0) {
    return <p className="py-12 text-center text-gray-500">{text.toursNone}</p>;
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {tours.map((tour) => <TourCard key={tour._id} tour={tour} onAddToCartClick={panel.open} />)}
      </div>
      <div className="mt-12 text-center">
        <Link
          href="/tours"
          className="inline-flex items-center gap-3 rounded-full bg-gradient-to-r from-amber-400 to-amber-500 px-10 py-4 font-semibold text-black transition-all duration-300 hover:scale-[1.02]"
        >
          <span>{text.viewAll}</span>
          <ArrowRight size={18} className="rtl:rotate-180" />
        </Link>
      </div>
      {panel.trip && (
        <BookingSidebar
          isOpen={panel.isOpen}
          onClose={panel.close}
          tour={panel.trip as unknown as React.ComponentProps<typeof BookingSidebar>['tour']}
        />
      )}
    </>
  );
}
