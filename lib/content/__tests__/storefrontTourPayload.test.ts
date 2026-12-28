import {
  toDestinationTourPayload,
  toToursIndexPayload,
  withFirstHighlights,
  withSharedPlaces,
} from '@/lib/content/storefrontTourPayload';

const sourceTour = {
  _id: { toString: () => 'tour-1' },
  title: 'Cairo highlights',
  description: 'Card search copy',
  slug: 'cairo-highlights',
  image: '/tour.jpg',
  discountPrice: 45,
  duration: '8 hours',
  bookingOptions: [{ label: 'Private', price: 45 }],
  availability: { type: 'daily', slots: [] },
  destination: { _id: 'dest-1', name: 'Cairo', slug: 'cairo', longDescription: 'large' },
  category: { _id: 'cat-1', name: 'Day trips', slug: 'day-trips', translations: { de: { name: 'Ausflüge' } } },
  translations: { de: { longDescription: 'very large translated content' } },
  itinerary: [{ title: 'Unused itinerary' }],
  faq: [{ question: 'Unused FAQ' }],
  images: Array.from({ length: 20 }, (_, index) => `/gallery-${index}.jpg`),
};

describe('storefront tour payloads', () => {
  it('keeps booking fields but removes detail-only content from destination pages', () => {
    const payload = toDestinationTourPayload(sourceTour);

    expect(payload).toMatchObject({
      _id: 'tour-1',
      title: 'Cairo highlights',
      bookingOptions: sourceTour.bookingOptions,
      availability: sourceTour.availability,
      destination: { _id: 'dest-1', name: 'Cairo', slug: 'cairo' },
      category: { _id: 'cat-1', name: 'Day trips', slug: 'day-trips' },
    });
    expect(payload).not.toHaveProperty('translations');
    expect(payload).not.toHaveProperty('itinerary');
    expect(payload).not.toHaveProperty('faq');
    expect(payload).not.toHaveProperty('images');
    expect(payload.category).not.toHaveProperty('translations');
  });

  it('emits only the fields needed by the all-tours cards and filters', () => {
    const payload = toToursIndexPayload(sourceTour);

    expect(payload).toMatchObject({
      _id: 'tour-1',
      title: 'Cairo highlights',
      description: 'Card search copy',
      destination: { name: 'Cairo' },
      categories: [{ name: 'Day trips' }],
    });
    // Only the option prices the card needs to show the trip page figure
    // (19 Nov 2026); never option labels, descriptions or booking setup.
    expect(payload.bookingOptions).toEqual([{ price: 45 }]);
    expect(JSON.stringify(payload.bookingOptions)).not.toContain('Private');
    expect(payload).not.toHaveProperty('availability');
    expect(payload).not.toHaveProperty('translations');
  });
});

describe('what a list page sends once', () => {
  it('gives equal places one object, and changes nothing else', () => {
    const tours = [1, 2, 3].map((n) => ({ _id: n, destination: { name: n === 3 ? 'Luxor' : 'Cairo' }, categories: [{ name: 'Day' }, { name: `K${n}` }] }));
    const shared = withSharedPlaces(tours);
    expect(shared).toEqual(tours);
    expect(shared[0].destination).toBe(shared[1].destination);
    expect(shared[0].categories[0]).toBe(shared[2].categories[0]);
    expect(withSharedPlaces([{ destination: null }, {}])).toEqual([{ destination: null }, {}]);
  });

  it('keeps the first different highlights the page lists, in their order', () => {
    const tours = [['a', ' a ', 'b'], [], ['c', 'd'], ['e', 'f', 'g'], ['h']].map((highlights, _id) => ({ _id, highlights }));
    const first = (list: Array<{ highlights?: string[] }>) =>
      [...new Set(list.flatMap((tour) => tour.highlights ?? []).map((word) => word.trim()))].slice(0, 6);
    const kept = withFirstHighlights(tours);
    expect(first(kept)).toEqual(first(tours));
    expect(kept.map((tour) => tour.highlights?.length)).toEqual([3, 0, 2, 3, undefined]);
  });
});
