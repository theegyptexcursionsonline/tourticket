import type { Metadata } from 'next';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { pageText } from '@/lib/i18n/pageText';
import AssistantsClient from './AssistantsClient';

// Customer-facing showcase for the three hosted travel assistants. It stays out
// of search indexes because the booking card runs the Foxes sample catalogue:
// its "Reserve now" makes a real (unpaid) reservation with the demo business.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const text = await pageText((await params).locale, 'assistants');
  return { title: text.metaTitle, description: text.metaDescription, robots: { index: false, follow: false } };
}

export default function AssistantsPage() {
  return (
    <>
      <Header startSolid />
      <main className="min-h-screen bg-slate-50 pt-20">
        <AssistantsClient />
      </main>
      <Footer />
    </>
  );
}
