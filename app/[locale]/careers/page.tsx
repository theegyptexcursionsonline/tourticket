// app/careers/page.tsx
import React from "react";
import { Metadata } from "next";
import CareersClientPage from "./CareersClientPage";
import OrganizationSchema from "@/components/schema/OrganizationSchema";
import WebSiteSchema from "@/components/schema/WebSiteSchema";
import { metadataAlternates } from '@/lib/i18n/seoAlternates';
import { pageText } from '@/lib/i18n/pageText';
import { requireRouteLocale } from '@/lib/i18n/routeLocale';
import { readForKeptPage } from '@/lib/content/keptPageRead';
import dbConnect from "@/lib/dbConnect";
import Job from "@/lib/models/Job";
import { Job as JobType } from "@/types";

// Enable ISR with 60 second revalidation for instant page loads
export const revalidate = 1800; // 30 min — storefront content; edge serves stale-while-revalidate so clicks stay instant

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  requireRouteLocale(locale);
  const text = await pageText(locale, 'careers');
  return {
    title: text.metaTitle,
    description: text.metaDescription,
    openGraph: {
      title: text.metaTitle,
      description: text.ogDescription,
      type: 'website',
    },
    alternates: metadataAlternates(locale, '/careers'),
  };
}

async function getJobs(): Promise<JobType[]> {
    return readForKeptPage('the open positions', async () => {
        await dbConnect();
        const jobs = await Job.find({ isActive: true }).sort({ createdAt: -1 }).lean();
        return JSON.parse(JSON.stringify(jobs)) as JobType[];
    }, []);
}

export default async function CareersPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    const [jobOpenings, text, hero] = await Promise.all([getJobs(), pageText(locale, 'careers'), pageText(locale, 'hero')]);
    return (
        <>
            <OrganizationSchema />
            <WebSiteSchema
                locale={locale}
                pageName={text.title}
                pageDescription={text.intro}
                pageUrl="/careers"
            />
            <CareersClientPage jobOpenings={jobOpenings} text={text} hero={hero} />
        </>
    );
}
