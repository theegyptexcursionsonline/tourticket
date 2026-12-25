/** @jest-environment node */
const findOne = jest.fn();
jest.mock('mongoose', () => ({
  __esModule: true,
  default: { connection: { db: { collection: () => ({ findOne }) } } },
}));

import { publishedAddress, publishedNumber } from '@/lib/tenant/publishedContact';
import { loadPaidTenant, paidTenantEmailBranding } from '@/lib/tenant/paidTenant';
import { renderEmailTemplate } from '@/lib/email/render';
import { SAMPLES } from '@/lib/email/sampleData';
import type { EmailType } from '@/lib/email/type';

const PLATFORM_NUMBER = '+20 11 42255624';
const PLATFORM_ADDRESS = 'booking@egypt-excursionsonline.com';
/** Every mail this site makes with a brand's identity on it. */
const BRAND_MAILS: EmailType[] = [
  'booking-confirmation', 'booking-cancellation', 'refund-issued', 'booking-update',
  'admin-booking-alert', 'operator-booking-update',
];

async function mail(type: EmailType, contact: Record<string, unknown> | undefined, name = 'Kairo Ausflüge Online') {
  findOne.mockResolvedValue({ tenantId: 'cairo-ausfluege', name, contact });
  const branding = paidTenantEmailBranding(await loadPaidTenant('cairo-ausfluege'));
  return renderEmailTemplate(type, { ...SAMPLES[type].data, ...branding });
}

describe('sample contact details', () => {
  it.each([
    ...Array.from({ length: 9 }, (_, i) => `+20 100 000 000${i + 1}`),
    '+20 100 123 4567', '+201001234567', '0020 100 000 0004', '+20-100-000-0002',
  ])('holds back %s however it is written', (value) => {
    expect(publishedNumber(value)).toBeUndefined();
  });

  it.each(['+20 11 42255624', '+20 100 000 0010', '+20 100 123 4568', '+49 30 1234567', '+20 1000 000 0011'])(
    'shows the real number %s as entered', (value) => { expect(publishedNumber(value)).toBe(value); });

  it('holds back the two domains that do not exist and nothing near them', () => {
    expect(publishedAddress('info@cairoausfluege.de')).toBeUndefined();
    expect(publishedAddress(' Support@MarsaAlamExcursions.com ')).toBeUndefined();
    expect(publishedAddress('info@kairoausfluege.de')).toBe('info@kairoausfluege.de');
    expect(publishedAddress('info@marsaalamexcursions.online')).toBe('info@marsaalamexcursions.online');
  });

  it.each([undefined, null, '', '  ', 0, {}])('treats %p as nothing to show', (value) => {
    expect(publishedNumber(value)).toBeUndefined();
    expect(publishedAddress(value)).toBeUndefined();
  });
});

describe('mails that carry a brand', () => {
  it.each(BRAND_MAILS)('%s: no sample detail, no other company’s detail, no empty contact line', async (type) => {
    const { html, text } = await mail(type, { phone: '+20 100 000 0002', email: 'info@cairoausfluege.de' });
    for (const part of [html, text]) {
      expect(part).not.toContain('100 000 0002');
      expect(part).not.toContain('cairoausfluege.de');
      expect(part).not.toContain(PLATFORM_NUMBER);
      expect(part).not.toContain(PLATFORM_ADDRESS);
      expect(part).not.toContain('Contact us:');
    }
    expect(html).not.toMatch(/href="mailto:"|WhatsApp us on/);
  });

  it.each(BRAND_MAILS)('%s: keeps a working address and drops only the sample number', async (type) => {
    const { text } = await mail(type, { phone: '+20 100 000 0001', email: 'info@aegyptenausfluege.de' });
    expect(text).toMatch(/^Contact us: info@aegyptenausfluege\.de$/m);
  });

  it.each(BRAND_MAILS)('%s: shows a real number as soon as it is entered', async (type) => {
    const { text } = await mail(type, { phone: '+20 65 3500000', email: 'info@cairoausfluege.de' });
    expect(text).toMatch(/^Contact us: \+20 65 3500000$/m);
  });

  it('always leaves the guest a way to reach us on the confirmation', async () => {
    const without = await mail('booking-confirmation', { phone: '+20 100 000 0008', email: 'info@marsaalamexcursions.com' });
    expect(without.text).toContain('Need changes? Reply to this email');
    const withAddress = await mail('booking-confirmation', { phone: '+20 100 000 0001', email: 'info@aegyptenausfluege.de' });
    expect(withAddress.text).not.toContain('Need changes?');
  });

  it('copes with a brand that has no contact record', async () => {
    const { text } = await mail('booking-update', undefined);
    expect(text).not.toContain('Contact us:');
  });

  it('does not copy staff alerts to an address that cannot receive them', async () => {
    findOne.mockResolvedValue({ name: 'Marsa Alam Excursions', contact: { email: 'info@marsaalamexcursions.com' } });
    expect((await loadPaidTenant('marsa-alam-excursions')).contactEmail).toBeUndefined();
  });
});

describe('this storefront', () => {
  it('keeps its own number and address, also when a brand’s record cannot be read', async () => {
    findOne.mockRejectedValue(new Error('down'));
    for (const id of ['default', 'cairo-ausfluege']) {
      const branding = paidTenantEmailBranding(await loadPaidTenant(id));
      const { text } = renderEmailTemplate('booking-update', { ...SAMPLES['booking-update'].data, ...branding });
      expect(text).toContain(`Contact us: ${PLATFORM_ADDRESS} | ${PLATFORM_NUMBER}`);
    }
  });
});
