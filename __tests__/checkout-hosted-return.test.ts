import fs from 'node:fs';
import path from 'node:path';

const source = (relativePath: string) => fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8');

describe('Stripe-hosted Checkout return contract', () => {
  it('does not present payment as a confirmed booking until durable booking rows agree', () => {
    const status = source('app/api/checkout/session-status/route.ts');
    const page = source('app/[locale]/checkout/return/page.tsx');

    expect(status).toContain("booking.status === 'Confirmed' && booking.paymentStatus === 'paid'");
    expect(status).toContain("session.metadata.checkout_experience !== 'hosted'");
    expect(status).toContain("session.payment_status === 'paid'");
    expect(status).toContain("? 'processing'");
    expect(status).toContain("'Cache-Control': 'no-store'");
    const words = JSON.parse(source('messages/en.json')).checkoutReturn;
    expect(page).toContain("t('processingTitle')");
    expect(words.processingTitle).toBe('Finalizing your booking');
    // The warning not to pay twice is part of every failure, in every language.
    expect(page).toContain("problem ? `${t(problem)} ${t('errorBody')}` : t('errorBody')");
    expect(words.errorBody).toContain('do not pay again');
    expect(page).toContain('bookingReferences');
    expect(page).toContain('attempt < 36 ? 5_000 : 20_000');
  });
});
