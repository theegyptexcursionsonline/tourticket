import fs from 'node:fs';
import path from 'node:path';
import { calculateCancellationPolicy } from '@/lib/bookings/cancellationPolicy';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');
const page = read('app/[locale]/faqs/FAQsClientPage.tsx');

it('says which currency the card is charged in, as checkout does', () => {
  expect(page).toContain('Your card is charged in US dollars; the exact dollar amount is shown at checkout before you pay.');
  expect(page).not.toMatch(/chosen currency|prevailing exchange rate/);
  for (const route of ['create-payment-intent', 'create-checkout-session']) {
    expect(read(`app/api/checkout/${route}/route.ts`)).toMatch(/currency: 'usd'/);
  }
});

it('states the cancellation window and refund tiers the code applies', () => {
  expect(page).toContain('Self-service cancellation closes 24 hours before departure. Refunds are 100% at 7+ days, 50% at 3–7 days, and 0% under 3 days.');
  const at = (hours: number) => {
    const now = new Date('2027-03-10T10:00:00Z');
    const departure = calculateCancellationPolicy({ dateString: '2027-03-20', time: '10:00', totalPrice: 100, now }).departureAtUtc;
    return calculateCancellationPolicy({ dateString: '2027-03-20', time: '10:00', totalPrice: 100, now: new Date(new Date(departure).getTime() - hours * 3_600_000) });
  };
  expect([7 * 24, 7 * 24 - 1, 3 * 24, 3 * 24 - 1].map((hours) => at(hours).refundPercentage)).toEqual([100, 50, 50, 0]);
  expect([24, 23].map((hours) => at(hours).customerCancellationAllowed)).toEqual([true, false]);
});
