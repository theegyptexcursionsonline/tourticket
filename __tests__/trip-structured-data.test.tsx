import { renderToStaticMarkup } from 'react-dom/server';
import TourSchema from '@/components/schema/TourSchema';
import { bookableTripPrice } from '@/lib/pricing/effectivePrice';
import { cancellationPolicySummary, CANCELLATION_POLICY_SUMMARY } from '@/lib/bookings/cancellationPolicy';

const tour = (extra = {}) => ({
  title: 'Nile & Pyramids', slug: 'nile-pyramids', urlType: 'direct', description: '<p>A day </script> out</p>', image: 'https://example.test/a.jpg', images: ['https://example.test/a.jpg', '/local.jpg'],
  discountPrice: 80, rating: 4.9, reviewCount: 312, destination: { name: 'Cairo' }, bookingOptions: [{ type: 'Per Person', label: 'Shared', price: 60 }, { type: 'Per Person', label: 'Private', price: 130 }], ...extra,
});
const read = (extra = {}, reviews: { rating: number }[] = [], locale = 'en') => {
  const html = renderToStaticMarkup(<TourSchema tour={tour(extra) as never} reviews={reviews} locale={locale} />);
  expect(html.match(/<\/script>/g)).toHaveLength(1);
  return JSON.parse(html.replace(/^<script[^>]*>|<\/script>$/g, ''))['@graph'][0];
};

it('states the name, picture and the price the page shows, in the currency that is charged', () => {
  const trip = read();
  expect(trip).toMatchObject({ name: 'Nile & Pyramids', image: ['https://example.test/a.jpg'], offers: { priceCurrency: 'USD' }, url: expect.stringMatching(/\/nile-pyramids$/) });
  expect(Number(trip.offers.price)).toBe(bookableTripPrice(tour() as never)!.price);
  expect(read({}, [], 'ar').url).toMatch(/\/ar\/nile-pyramids$/);
});

it('gives a rating only from the reviews on the page, never from the stored figure', () => {
  expect(read()).not.toHaveProperty('aggregateRating');
  expect(read({}, [{ rating: 5 }, { rating: 4 }, { rating: 0 }]).aggregateRating).toMatchObject({ ratingValue: '4.5', reviewCount: 2 });
});

it('gives no price where the page says price on request', () => {
  expect(read({ discountPrice: 0, bookingOptions: [{ type: 'Per Person', label: 'x', price: 0 }] })).not.toHaveProperty('offers');
});

it('the cancellation line is there in each language with the same tiers', () => {
  expect(cancellationPolicySummary('en')).toBe(CANCELLATION_POLICY_SUMMARY);
  for (const locale of ['ar', 'de', 'fr', 'es']) {
    const line = cancellationPolicySummary(locale);
    expect(line).not.toBe(CANCELLATION_POLICY_SUMMARY);
    for (const figure of ['24', '100', '50', '7', '3']) expect(line).toContain(figure);
  }
});
