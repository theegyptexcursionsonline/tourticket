'use client';

import React, { useState } from "react";
import { Plus, Minus } from "lucide-react";
import { Link } from '@/i18n/routing';

// Import reusable components
import Header from "@/components/Header";
import PageHero from "@/components/PageHero";
import Footer from "@/components/Footer";
import type { PageTexts } from "@/lib/i18n/pageText";


const FaqItem = ({ item }: { item: PageTexts['faqs']['groups'][number]['faqs'][number] }) => {
    const [isOpen, setIsOpen] = useState(false);

    return (
        <div className="border-b border-slate-200 py-6 group">
            <button
                onClick={() => setIsOpen(!isOpen)}
                aria-expanded={isOpen}
                className="w-full flex justify-between items-center text-start hover:text-red-600 transition-colors"
            >
                <h3 className="text-lg font-semibold text-slate-800 group-hover:text-red-600 transition-colors">{item.question}</h3>
                {isOpen ? (
                    <Minus className="w-6 h-6 text-red-500 transition-transform duration-300 transform rotate-180" />
                ) : (
                    <Plus className="w-6 h-6 text-slate-500 transition-transform duration-300" />
                )}
            </button>
            <div
                className={`grid transition-all duration-500 ease-in-out ${
                    isOpen ? 'grid-rows-[1fr] opacity-100 pt-4' : 'grid-rows-[0fr] opacity-0'
                }`}
            >
                <div className="overflow-hidden">
                    <p className="text-slate-600">
                        {item.answer}
                    </p>
                </div>
            </div>
        </div>
    );
};

// =================================================================
// --- FAQs PAGE COMPONENT ---
// =================================================================
export default function FAQsClientPage({ text, hero }: { text: PageTexts['faqs']; hero: PageTexts['hero'] }) {
  return (
    <div className="bg-white text-slate-800 min-h-screen flex flex-col">
      <PageHero text={hero} />
      <Header />

      <main className="container mx-auto px-4 py-12 flex-grow">
        <div className="max-w-4xl mx-auto">
          <section className="text-center mb-12">
            <h1 className="text-4xl sm:text-5xl font-extrabold text-slate-900 mb-4">
              {text.title}
            </h1>
            <p className="text-lg text-slate-600 max-w-2xl mx-auto">
              {text.intro}
            </p>
          </section>

          {text.groups.map((category, catIndex) => (
            <div key={catIndex} className="mb-12">
              <h2 className="text-2xl font-bold text-slate-900 mb-6 border-b-2 border-red-600 pb-2 inline-block">
                {category.category}
              </h2>
              <div className="space-y-4">
                {category.faqs.map((faq, faqIndex) => (
                  <FaqItem key={faqIndex} item={faq} />
                ))}
              </div>
            </div>
          ))}

          <section className="text-center mt-12">
            <p className="text-lg text-slate-700">
              {text.more}
            </p>
            <Link
              href="/contact" 
              className="mt-4 inline-block px-8 py-3 bg-red-600 text-white font-semibold rounded-md hover:bg-red-700 transition-colors"
            >
              {text.contact}
            </Link>
          </section>
        </div>
      </main>

      <Footer />
    </div>
  );
}
