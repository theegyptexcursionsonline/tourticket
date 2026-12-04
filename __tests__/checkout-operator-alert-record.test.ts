/** @jest-environment node */
/**
 * The checkout route tells the team about a booking at the moment it is made.
 * Before this, the outcome was only logged: a booking whose team alert went
 * out, and one whose alert failed, looked the same on the admin screen. The
 * payment webhook already records both states; checkout now does the same.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const source = readFileSync(path.join(process.cwd(), 'app/api/checkout/route.ts'), 'utf8');

function alertBlock(): string {
  const start = source.indexOf('await EmailService.sendAdminBookingAlert(');
  expect(start).toBeGreaterThan(-1);
  const end = source.indexOf('// CUSTOMER EMAIL', start);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe('checkout records the team alert on the booking', () => {
  it('marks the bookings notified after the alert is accepted', () => {
    const block = alertBlock();
    const sent = block.indexOf('operatorNotificationSentAt: new Date()');
    const caught = block.indexOf('} catch (emailError)');
    expect(sent).toBeGreaterThan(-1);
    expect(sent).toBeLessThan(caught);
    expect(block.slice(0, caught)).toContain('$unset: { operatorNotificationFailedAt: 1, operatorNotificationFailureCode: 1 }');
  });

  it('records a failed alert with its reason instead of only logging it', () => {
    const block = alertBlock();
    const caught = block.indexOf('} catch (emailError)');
    const failure = block.slice(caught);
    expect(failure).toContain('operatorNotificationFailedAt: new Date()');
    expect(failure).toContain('operatorNotificationFailureCode: failureCode');
  });

  it('never lets the record write fail the booking', () => {
    const block = alertBlock();
    const writes = block.match(/Booking\.updateMany\([\s\S]*?\)\.catch\(\(\) => undefined\)/g) || [];
    expect(writes).toHaveLength(2);
  });
});
