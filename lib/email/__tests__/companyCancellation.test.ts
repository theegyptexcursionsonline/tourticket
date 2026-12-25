import { bookingCancellation } from '@/lib/email/templates/booking-cancellation';

const base = {
  customerName: 'Amira', customerEmail: 'traveller@example.com', tourTitle: 'Reef day', bookingDate: 'Friday', bookingId: 'EEO-1',
  companyName: 'Egypt Excursions Online', primaryColor: '#000', contactEmail: 'a@example.com', supportEmail: 'a@example.com', website: 'https://example.com', year: 2026,
};
const text = (extra: object) => JSON.stringify(bookingCancellation({ ...base, ...extra } as never));

describe('cancellation message', () => {
  it('says we cancelled and everything paid comes back', () => {
    const sent = text({ cancelledBy: 'company', refundAmount: '$88.00', earlierRefundAmount: '$20.00', refundProcessingDays: 5, cancellationReason: 'Boat out of service' });
    expect(sent).toContain('We had to cancel your booking');
    expect(sent).toContain('you get back everything you paid. $88.00 will return');
    expect(sent).toContain('on top of the $20.00');
    expect(sent).not.toContain('under the cancellation policy');
  });
  it('is honest about money to return by hand and about nothing paid', () => {
    expect(text({ cancelledBy: 'company', refundToArrange: '$108.00' })).toContain('everything you paid: $108.00');
    expect(text({ cancelledBy: 'company' })).toContain('nothing to refund');
    expect(text({ cancelledBy: 'company' })).not.toContain('under the cancellation policy');
  });
  it('keeps the message for a customer cancellation as it was', () => {
    expect(text({ refundAmount: '$54.00', refundProcessingDays: 5 })).toMatch(/Booking cancelled.*Refund on its way/);
    expect(text({})).toContain('No refund is due under the cancellation policy');
  });
});
