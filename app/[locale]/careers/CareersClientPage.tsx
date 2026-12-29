'use client';

import React from "react";
import { MapPin, Briefcase } from "lucide-react";
import { Link } from '@/i18n/routing';

// Import reusable components
import Header from "@/components/Header";
import PageHero from "@/components/PageHero";
import Footer from "@/components/Footer";
import { Job as JobType } from "@/types"; // Assuming Job type is defined in types/index.ts
import type { PageTexts } from "@/lib/i18n/pageText";

interface CareersClientPageProps {
    jobOpenings: JobType[];
    text: PageTexts['careers'];
    hero: PageTexts['hero'];
}

export default function CareersClientPage({ jobOpenings, text, hero }: CareersClientPageProps) {
  return (
    <div className="bg-white text-slate-800 min-h-screen flex flex-col">
      <PageHero text={hero} imageAlt={text.imageAlt} />
      <Header />

      <main className="container mx-auto px-4 py-16 flex-grow">
        <div className="max-w-4xl mx-auto">
          <section className="text-center mb-12">
            <h1 className="text-4xl sm:text-5xl font-extrabold text-slate-900 mb-4">
              {text.title}
            </h1>
            <p className="text-lg text-slate-600 max-w-2xl mx-auto">
              {text.intro}
            </p>
          </section>
          
          <section className="mb-12">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-6 text-center md:text-start">
              {text.openings}
            </h2>
            <div className="space-y-6">
              {jobOpenings.length > 0 ? (
                jobOpenings.map((job) => (
                  <div 
                    key={job._id}
                    className="bg-slate-50 p-6 rounded-lg shadow-sm hover:shadow-lg transition-shadow duration-300"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
                      <div>
                        <h3 className="text-xl font-semibold text-slate-900">{job.title}</h3>
                        <div className="flex items-center gap-4 text-sm text-slate-600 mt-1">
                          <div className="flex items-center gap-1">
                            <MapPin size={16} />
                            <span>{job.location}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Briefcase size={16} />
                            <span>{job.type}</span>
                          </div>
                        </div>
                      </div>
                      <Link
                        href={job.link || `/careers/${job._id}`}
                        className="inline-flex justify-center items-center h-10 px-6 bg-red-600 text-white rounded-md font-semibold hover:bg-red-700 transition-colors flex-shrink-0"
                      >
                        {text.apply}
                      </Link>
                    </div>
                    <p className="text-slate-700 text-sm leading-relaxed">
                      {job.description}
                    </p>
                  </div>
                ))
              ) : (
                <div className="text-center py-10 bg-slate-50 rounded-lg">
                    <p className="text-slate-600">{text.none}</p>
                </div>
              )}
            </div>
          </section>

          <section className="text-center mt-12">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-4">
              {text.otherTitle}
            </h2>
            <p className="text-lg text-slate-600 max-w-2xl mx-auto mb-6">
              {text.otherText}
            </p>
            <Link 
              href="/contact" 
              className="inline-block px-8 py-3 bg-slate-800 text-white rounded-md font-semibold hover:bg-red-600 transition-colors"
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
