import { cardPriceOptions, compactPriceOptions, customerPriceUnit, listingCompareAtPrice, listingFromPrice } from '@/lib/pricing/effectivePrice';

const pick = <T,>(seed: () => number, list: T[]): T => list[Math.floor(seed() * list.length)];
const random = (start: number) => { let state = start; return () => { state = (state * 16807) % 2147483647; return state / 2147483647; }; };

it('leaves out only what cannot change a price: ten thousand made-up trips read the same', () => {
  const seed = random(20261228);
  const amounts = [0, 45, 45, 60.5, 120, null, undefined];
  for (let run = 0; run < 10_000; run += 1) {
    const trip = {
      discountPrice: pick(seed, [50, 0, undefined]),
      originalPrice: pick(seed, [80, undefined]),
      discountPercent: pick(seed, [0, 10, undefined]),
      pricingSummary: pick(seed, [{ fromPrice: 44, version: 1 }, { fromPrice: 0 }, undefined]),
    };
    const bookingOptions = Array.from({ length: Math.floor(seed() * 5) }, () => ({
      label: 'x',
      price: pick(seed, amounts),
      type: pick(seed, ['Per Person', 'Per Group', 'Per Couple', undefined]),
      applyTourDiscount: pick(seed, [true, false, undefined]),
      timeSlots: Array.from({ length: Math.floor(seed() * 4) }, () => ({ time: '08:00', price: pick(seed, amounts) })),
    }));
    const full = { ...trip, bookingOptions: compactPriceOptions(bookingOptions) } as never;
    const small = { ...trip, bookingOptions: cardPriceOptions(bookingOptions) } as never;
    expect([listingFromPrice(small), listingCompareAtPrice(small), customerPriceUnit(small)])
      .toEqual([listingFromPrice(full), listingCompareAtPrice(full), customerPriceUnit(full)]);
  }
});

it('writes a price that comes ten times once', () => {
  const option = { price: 45, type: 'Per Person', timeSlots: Array.from({ length: 10 }, () => ({ price: 45 })) };
  expect(cardPriceOptions([option, option, { price: 45, type: 'Per Person', timeSlots: [{ time: '08:00' }] }]))
    .toEqual([{ price: 45, type: 'Per Person', timeSlots: [{ price: 45 }] }, { price: 45, type: 'Per Person' }]);
  expect(cardPriceOptions(undefined)).toBeUndefined();
});
