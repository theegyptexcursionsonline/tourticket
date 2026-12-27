/** @jest-environment node */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Booking from '@/lib/models/Booking';
import { MailDeliveryError } from '@/lib/mailgun';
import { deliverCheckoutNotifications, SEND_NOT_CONFIRMED } from '@/lib/bookings/checkoutNotificationDelivery';

// The payment event is repeated whenever our answer is late or lost. Real database engine;
// no mail leaves: the senders are plain functions.
let server: MongoMemoryServer;
let ids: mongoose.Types.ObjectId[];
beforeAll(async () => { server = await MongoMemoryServer.create(); await mongoose.connect(server.getUri()); }, 60_000);
afterAll(async () => { await mongoose.disconnect(); await server?.stop(); }, 60_000);
beforeEach(async () => {
  await Booking.collection.deleteMany({});
  ids = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
  await Booking.collection.insertMany(ids.map((_id, i) => ({ _id, bookingReference: `R${i}`, paymentId: 'pi_1' })) as never);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

const ok = () => jest.fn(async () => undefined);
const failing = (error: unknown) => jest.fn(async () => { throw error; });
const rows = () => Booking.collection.find({}).sort({ bookingReference: 1 }).toArray();

it('sends each mail once, also when the event arrives several times together and again later', async () => {
  const sendCustomer = ok(); const sendOperator = ok();
  const go = (order: typeof ids) => deliverCheckoutNotifications({ bookingIds: order, sendCustomer, sendOperator });
  const together = await Promise.all([go(ids), go([...ids].reverse()), go(ids)]);
  expect(together.filter(({ customer }) => customer === 'sent')).toHaveLength(1);
  expect(await go(ids)).toEqual({ customer: 'already_handled', operator: 'already_handled' });
  expect(sendCustomer).toHaveBeenCalledTimes(1);
  expect(sendOperator).toHaveBeenCalledTimes(1);
  for (const row of await rows()) {
    expect(row.confirmationSentAt).toBeInstanceOf(Date);
    expect(row.operatorNotificationSentAt).toBeInstanceOf(Date);
    for (const left of ['confirmationClaimedAt', 'confirmationEmailFailedAt', 'confirmationEmailFailureCode']) expect(row).not.toHaveProperty(left);
  }
});

it('does not send again after a stop between sending and writing it down, and shows staff why', async () => {
  const sendCustomer = ok();
  const real = Booking.updateMany.bind(Booking) as (...args: unknown[]) => unknown;
  const update = jest.spyOn(Booking, 'updateMany');
  // The first write marks the send as begun; the one after the mail never happens.
  let writes = 0;
  update.mockImplementation(((...args: unknown[]) => {
    writes += 1;
    if (writes === 2) return Promise.reject(new Error('worker stopped'));
    return real(...args);
  }) as never);
  await deliverCheckoutNotifications({ bookingIds: ids, sendCustomer });
  update.mockRestore();
  expect((await deliverCheckoutNotifications({ bookingIds: ids, sendCustomer })).customer).toBe('already_handled');
  expect(sendCustomer).toHaveBeenCalledTimes(1);
  for (const row of await rows()) expect(row).toMatchObject({ confirmationEmailFailureCode: SEND_NOT_CONFIRMED });
});

it('keeps the two mails independent of each other', async () => {
  const sendOperator = ok();
  expect(await deliverCheckoutNotifications({ bookingIds: ids, sendCustomer: failing(new Error('no template')), sendOperator }))
    .toEqual({ customer: 'failed', operator: 'sent' });
  expect((await rows())[1]).toMatchObject({ confirmationEmailFailureCode: 'no template', operatorNotificationSentAt: expect.any(Date) });
});

it.each([
  ['refused by the provider', new MailDeliveryError({ status: 400 }), 2],
  ['stopped before the provider', new Error('no address'), 2],
  ['answered with a fault of its own', new MailDeliveryError({ status: 502 }), 1],
  ['not answered at all', new MailDeliveryError(new Error('timeout')), 1],
])('a mail %s is tried again only when it surely did not go out', async (_what, error, times) => {
  const send = failing(error);
  for (let delivery = 0; delivery < 2; delivery += 1) await deliverCheckoutNotifications({ bookingIds: ids, sendCustomer: send });
  expect(send).toHaveBeenCalledTimes(times);
  expect((await rows())[0].confirmationEmailFailedAt).toBeInstanceOf(Date);
});

it('sends nothing when the right to send cannot be written', async () => {
  const sendCustomer = ok();
  jest.spyOn(Booking, 'updateOne').mockRejectedValueOnce(new Error('database away') as never);
  expect((await deliverCheckoutNotifications({ bookingIds: ids, sendCustomer })).customer).toBe('failed');
  expect(sendCustomer).not.toHaveBeenCalled();
});
