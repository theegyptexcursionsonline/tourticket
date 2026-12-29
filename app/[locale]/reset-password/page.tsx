import type {Metadata} from 'next';
import {connection} from 'next/server';
import {pageText} from '@/lib/i18n/pageText';
import ResetPasswordClient from './ResetPasswordClient';
import {PRIVATE_ROUTE_METADATA} from '@/lib/seo/privateRouteMetadata';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function generateMetadata({params}: {params: Promise<{locale: string}>}): Promise<Metadata> {
  const text = await pageText((await params).locale, 'reset');
  return {...PRIVATE_ROUTE_METADATA, title: text.metaTitle, description: text.metaDescription};
}

interface ResetPasswordPageProps {
  searchParams: Promise<{
    token?: string | string[];
    email?: string | string[];
    src?: string | string[];
  }>;
}

const firstQueryValue = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] || '' : value || '';

export default async function ResetPasswordPage({searchParams}: ResetPasswordPageProps) {
  await connection();
  const query = await searchParams;
  return (
    <ResetPasswordClient
      token={firstQueryValue(query.token).trim()}
      email={firstQueryValue(query.email).trim()}
      // The mobile app and the storefront keep separate token stores, so the
      // link says which one issued it. Anything other than an explicit `web`
      // keeps the existing mobile behaviour untouched.
      endpoint={
        firstQueryValue(query.src).trim() === 'web'
          ? '/api/auth/reset-password'
          : '/api/mobile-auth/reset-password'
      }
    />
  );
}
