// What a trip page tells search engines about itself: the same name, picture and
// price a visitor sees on it, and a rating only from reviews shown on it.
import React from 'react';
import type { ITour } from '@/lib/models/Tour';
import type { Review } from '@/types';
import { serializeJsonLd } from '@/lib/security/serializeJsonLd';
import { localizedTourContentPath } from '@/lib/content/contentUrl';
import { localizedAbsoluteUrl, SEO_BASE_URL } from '@/lib/i18n/seoAlternates';
import { bookableTripPrice } from '@/lib/pricing/effectivePrice';

const SELLER = { '@type': 'Organization', '@id': `${SEO_BASE_URL}/#organization`, name: 'Egypt Excursions Online', url: SEO_BASE_URL };

const plainText = (value: unknown) => (typeof value === 'string'
  ? value.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
  : '');

interface Props {
  tour: ITour;
  reviews: Pick<Review, 'rating'>[];
  locale: string;
}

export default function TourSchema({ tour, reviews, locale }: Props) {
  const name = plainText(tour.title);
  if (!name || !tour.slug) return null;

  const url = `${SEO_BASE_URL}${localizedTourContentPath(tour as unknown as Parameters<typeof localizedTourContentPath>[0], locale)}`;
  const description = plainText(tour.description).slice(0, 500);
  const images = [...new Set([tour.image, ...(tour.images || [])])].filter((image) => /^https:\/\//.test(String(image))).slice(0, 5);
  // Null where the page says "price on request". Always US dollars: that is what is charged.
  const price = bookableTripPrice(tour as unknown as Parameters<typeof bookableTripPrice>[0])?.price;
  const ratings = reviews.map(({ rating }) => Number(rating)).filter((rating) => rating >= 1 && rating <= 5);
  const destination = tour.destination as unknown as { name?: string } | null;

  const graph = [
    {
      '@type': ['Product', 'TouristTrip'],
      '@id': `${url}#trip`,
      name,
      url,
      ...(description ? { description } : {}),
      ...(images.length ? { image: images } : {}),
      brand: SELLER,
      provider: SELLER,
      ...(price ? { offers: { '@type': 'Offer', price: price.toFixed(2), priceCurrency: 'USD', url } } : {}),
      ...(ratings.length
        ? {
            aggregateRating: {
              '@type': 'AggregateRating',
              ratingValue: (ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length).toFixed(1),
              reviewCount: ratings.length,
              bestRating: 5,
              worstRating: 1,
            },
          }
        : {}),
      ...(destination?.name ? { itinerary: { '@type': 'Place', name: destination.name } } : {}),
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Egypt Excursions Online', item: localizedAbsoluteUrl(locale, '/') },
        { '@type': 'ListItem', position: 2, name, item: url },
      ],
    },
  ];

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd({ '@context': 'https://schema.org', '@graph': graph }) }}
    />
  );
}
