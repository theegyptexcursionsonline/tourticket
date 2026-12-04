/**
 * Who hears about a booking.
 *
 * Every brand on this storefront is a site of the Egypt Excursions Online
 * network, run by one operations team that reads the platform inbox. A paid
 * El Gouna booking (30 Nov 2026) was announced only to the brand's own mailbox,
 * so the team never heard of it. The team inbox now receives every brand's
 * alert and the brand's own address gets a copy; with no address at all the
 * send fails loudly so the booking records it.
 */
jest.mock('@/lib/mailgun', () => ({
  __esModule: true,
  sendEmail: jest.fn(),
  isValidEmailAddress: (value: unknown) => typeof value === 'string' && /.+@.+\..+/.test(value),
  InvalidRecipientError: class extends Error {},
}));

import { EmailService, NoOperationsRecipientError } from '@/lib/email/emailService';
import { sendEmail } from '@/lib/mailgun';
import { SAMPLES } from '../sampleData';

const send = sendEmail as jest.Mock;
const ORIGINAL_ENV = { ...process.env };

const alert = (extra: Record<string, unknown> = {}) =>
  ({ ...SAMPLES['admin-booking-alert'].data, ...extra }) as never;
const operatorUpdate = (extra: Record<string, unknown> = {}) =>
  ({ ...SAMPLES['operator-booking-update'].data, ...extra }) as never;

beforeEach(() => {
  send.mockReset();
  send.mockResolvedValue(undefined);
  process.env.ADMIN_NOTIFICATION_EMAIL = 'platform-ops@example.com';
  delete process.env.OPERATOR_NOTIFICATION_EMAIL;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  jest.restoreAllMocks();
});

describe('admin booking alert routing', () => {
  it('goes to the platform inbox for the platform’s own tenant', async () => {
    await EmailService.sendAdminBookingAlert(alert({ tenantId: 'default' }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].to).toBe('platform-ops@example.com');
    expect(send.mock.calls[0][0].cc).toBeUndefined();
  });

  it('treats a missing tenantId as the platform tenant', async () => {
    await EmailService.sendAdminBookingAlert(alert());
    expect(send.mock.calls[0][0].to).toBe('platform-ops@example.com');
  });

  it('ignores a notification address passed for the platform tenant', async () => {
    await EmailService.sendAdminBookingAlert(alert({ tenantId: 'default', notificationEmail: 'someone@example.org' }));
    expect(send.mock.calls[0][0]).toMatchObject({ to: 'platform-ops@example.com' });
    expect(send.mock.calls[0][0].cc).toBeUndefined();
  });

  it('reaches the team inbox for a network brand and copies the brand’s own address', async () => {
    await EmailService.sendAdminBookingAlert(alert({
      tenantId: 'el-gouna',
      notificationEmail: 'ops@elgounaexcursions.example',
      companyName: 'El Gouna Excursions',
    }));

    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0][0];
    expect(message.to).toBe('platform-ops@example.com');
    expect(message.cc).toBe('ops@elgounaexcursions.example');
    expect(message.fromName).toBe('El Gouna Excursions');
    expect(message.html).toContain('El Gouna Excursions');
  });

  it('reaches the team inbox for a brand with no address of its own', async () => {
    await EmailService.sendAdminBookingAlert(alert({ tenantId: 'el-gouna' }));
    expect(send.mock.calls[0][0].to).toBe('platform-ops@example.com');
    expect(send.mock.calls[0][0].cc).toBeUndefined();
  });

  it('does not copy the same address twice', async () => {
    await EmailService.sendAdminBookingAlert(alert({ tenantId: 'el-gouna', notificationEmail: 'PLATFORM-OPS@example.com' }));
    expect(send.mock.calls[0][0].cc).toBeUndefined();
  });

  it('ignores a malformed brand address rather than failing the team’s alert', async () => {
    await EmailService.sendAdminBookingAlert(alert({ tenantId: 'el-gouna', notificationEmail: 'not an address' }));
    expect(send.mock.calls[0][0]).toMatchObject({ to: 'platform-ops@example.com' });
    expect(send.mock.calls[0][0].cc).toBeUndefined();
  });

  it('falls back to the brand’s own address when the team inbox is not configured', async () => {
    delete process.env.ADMIN_NOTIFICATION_EMAIL;
    await EmailService.sendAdminBookingAlert(alert({ tenantId: 'el-gouna', notificationEmail: 'ops@elgounaexcursions.example' }));
    expect(send.mock.calls[0][0].to).toBe('ops@elgounaexcursions.example');
    expect(send.mock.calls[0][0].cc).toBeUndefined();
  });

  it('fails loudly, never silently, when there is no address at all', async () => {
    delete process.env.ADMIN_NOTIFICATION_EMAIL;
    await expect(EmailService.sendAdminBookingAlert(alert({ tenantId: 'default' })))
      .rejects.toMatchObject({ code: 'no_operations_recipient' });
    await expect(EmailService.sendAdminBookingAlert(alert({ tenantId: 'el-gouna' })))
      .rejects.toBeInstanceOf(NoOperationsRecipientError);
    expect(send).not.toHaveBeenCalled();
  });

  it('passes a provider failure back to the caller so it is recorded', async () => {
    send.mockRejectedValueOnce(Object.assign(new Error('provider down'), { status: 503 }));
    await expect(EmailService.sendAdminBookingAlert(alert({ tenantId: 'el-gouna' }))).rejects.toThrow('provider down');
  });
});

describe('operator booking update routing', () => {
  it('prefers the operator inbox for the platform tenant', async () => {
    process.env.OPERATOR_NOTIFICATION_EMAIL = 'operations@example.com';
    await EmailService.sendOperatorBookingUpdate(operatorUpdate({ tenantId: 'default' }));
    expect(send.mock.calls[0][0].to).toBe('operations@example.com');
  });

  it('reaches the operator inbox for a network brand and copies the brand', async () => {
    process.env.OPERATOR_NOTIFICATION_EMAIL = 'operations@example.com';
    await EmailService.sendOperatorBookingUpdate(operatorUpdate({
      tenantId: 'el-gouna',
      notificationEmail: 'ops@elgounaexcursions.example',
      companyName: 'El Gouna Excursions',
    }));
    expect(send.mock.calls[0][0]).toMatchObject({ to: 'operations@example.com', cc: 'ops@elgounaexcursions.example' });
  });

  it('uses the platform inbox when no operator inbox is set', async () => {
    await EmailService.sendOperatorBookingUpdate(operatorUpdate({ tenantId: 'el-gouna' }));
    expect(send.mock.calls[0][0].to).toBe('platform-ops@example.com');
  });

  it('fails loudly with no address at all', async () => {
    delete process.env.ADMIN_NOTIFICATION_EMAIL;
    await expect(EmailService.sendOperatorBookingUpdate(operatorUpdate({ tenantId: 'el-gouna' })))
      .rejects.toMatchObject({ code: 'no_operations_recipient' });
    expect(send).not.toHaveBeenCalled();
  });
});

describe('brand identity reaches the subject line', () => {
  it('names the brand, not the platform, in a white-label welcome', async () => {
    await EmailService.sendWelcomeEmail({
      customerName: 'Amira Hassan',
      customerEmail: 'traveller@example.com',
      dashboardLink: 'https://elgounaexcursions.example/user/dashboard',
      companyName: 'El Gouna Excursions',
      supportEmail: 'hello@elgounaexcursions.example',
      baseUrl: 'https://elgounaexcursions.example',
    } as never);

    const message = send.mock.calls[0][0];
    expect(message.subject).toContain('El Gouna Excursions');
    expect(message.subject).not.toContain('Egypt Excursions Online');
    expect(message.text).not.toContain('Egypt Excursions Online');
  });

  it('names the brand in an admin invitation subject', async () => {
    await EmailService.sendAdminInviteEmail({
      inviteeName: 'Sara Kamal',
      inviteeEmail: 'newadmin@example.com',
      inviterName: 'Operations Lead',
      temporaryPassword: '',
      role: 'Operations Manager',
      permissions: ['Manage bookings'],
      portalLink: 'https://elgounaexcursions.example/admin',
      companyName: 'El Gouna Excursions',
    } as never);

    expect(send.mock.calls[0][0].subject).toContain('El Gouna Excursions');
  });

  it('still says Egypt Excursions Online for the platform’s own brand', async () => {
    await EmailService.sendWelcomeEmail({
      customerName: 'Amira Hassan',
      customerEmail: 'traveller@example.com',
      dashboardLink: 'https://egypt-excursionsonline.com/user/dashboard',
    } as never);

    expect(send.mock.calls[0][0].subject).toContain('Egypt Excursions Online');
  });
});
