import Image from 'next/image';
import type { PageTexts } from '@/lib/i18n/pageText';

/** The dark opening of the about, careers and questions pages. */
export default function PageHero({ text, imageAlt }: { text: PageTexts['hero']; imageAlt?: string }) {
  return (
    <div className="relative h-96 bg-slate-900 flex items-center justify-center text-white text-center px-4 overflow-hidden">
      <div className="absolute inset-0 z-0 opacity-20">
        <Image src="/about.png" alt={imageAlt ?? text.imageAlt} fill sizes="100vw" className="object-cover" />
      </div>
      <div className="relative z-10">
        <p className="text-4xl sm:text-5xl md:text-6xl font-extrabold tracking-tight">{text.title}</p>
        <p className="mt-4 text-lg sm:text-xl max-w-2xl mx-auto opacity-80">{text.text}</p>
      </div>
    </div>
  );
}
