/** @jest-environment node */
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Booking from '@/lib/models/Booking';

// The paid-booking confirmation (Stripe webhook) and the app checkout claim update bookings with
// an update pipeline. The data layer now refuses a pipeline unless the call says so, which would
// leave a paid booking unconfirmed. These run the same update shapes on the booking model against
// the in-memory database, so the calls keep working and keep their meaning.

let server: MongoMemoryServer;
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri(), { autoIndex: false });
}, 60_000);
afterAll(async () => {
  await mongoose.disconnect();
  await server?.stop();
});
beforeEach(async () => {
  await mongoose.connection.db!.dropDatabase();
});

async function rawBooking(fields: Record<string, unknown>) {
  const { insertedId } = await Booking.collection.insertOne({ status: 'Pending', paymentStatus: 'pending', totalPrice: 120, ...fields });
  return insertedId as mongoose.Types.ObjectId;
}

describe('paid booking confirmation pipeline', () => {
  const confirm = (ids: mongoose.Types.ObjectId[], paymentId: string, confirmedAt: Date) =>
    Booking.updateMany(
      { _id: { $in: ids }, paymentId, status: { $in: ['Pending', 'Confirmed'] } },
      [{ $set: {
        status: 'Confirmed',
        paymentStatus: 'paid',
        amountPaid: '$totalPrice',
        paymentConfirmedAt: { $ifNull: ['$paymentConfirmedAt', confirmedAt] },
        paymentConfirmedBy: `stripe:${paymentId}`,
      } }],
      { updatePipeline: true },
    );

  it('confirms, records the paid amount from the booking itself, and keeps the first confirmation time', async () => {
    const first = new Date('2026-12-01T10:00:00Z');
    const a = await rawBooking({ paymentId: 'pi_1', totalPrice: 120 });
    const b = await rawBooking({ paymentId: 'pi_1', totalPrice: 80, status: 'Confirmed', paymentConfirmedAt: first });
    const result = await confirm([a, b], 'pi_1', new Date('2026-12-02T10:00:00Z'));
    expect(result.modifiedCount).toBe(2);
    const [ra, rb] = await Promise.all([Booking.collection.findOne({ _id: a }), Booking.collection.findOne({ _id: b })]);
    expect(ra).toMatchObject({ status: 'Confirmed', paymentStatus: 'paid', amountPaid: 120, paymentConfirmedBy: 'stripe:pi_1' });
    expect(ra!.paymentConfirmedAt).toEqual(new Date('2026-12-02T10:00:00Z'));
    expect(rb).toMatchObject({ amountPaid: 80 });
    expect(rb!.paymentConfirmedAt).toEqual(first);
  });

  it('never touches a cancelled booking or another payment', async () => {
    const cancelled = await rawBooking({ paymentId: 'pi_2', status: 'Cancelled' });
    const other = await rawBooking({ paymentId: 'pi_other' });
    const result = await confirm([cancelled, other], 'pi_2', new Date());
    expect(result.matchedCount).toBe(0);
    expect(await Booking.collection.findOne({ _id: cancelled })).toMatchObject({ status: 'Cancelled', paymentStatus: 'pending' });
  });

  it('the same pipeline without the option is refused, so leaving it out can never pass silently', async () => {
    const id = await rawBooking({ paymentId: 'pi_3' });
    await expect(
      (async () => Booking.updateMany({ _id: id }, [{ $set: { status: 'Confirmed' } }]))(),
    ).rejects.toThrow('updatePipeline');
    expect(await Booking.collection.findOne({ _id: id })).toMatchObject({ status: 'Pending' });
  });
});

describe('app checkout claim pipeline', () => {
  it('returns the updated booking and removes the failure code in the same step', async () => {
    const id = await rawBooking({ inventoryReservationState: 'pending_conversion', inventoryReservationFailureCode: 'HOLD_LOST' });
    const claimed = await Booking.findOneAndUpdate(
      { _id: id, inventoryReservationState: 'pending_conversion' },
      [
        { $set: { inventoryReservationState: 'converted', inventoryReservationFinalizedAt: { $ifNull: ['$inventoryReservationFinalizedAt', new Date('2026-12-18T12:00:00Z')] } } },
        { $unset: 'inventoryReservationFailureCode' },
      ],
      { returnDocument: 'after', updatePipeline: true },
    ).lean<Record<string, unknown> | null>();
    expect(claimed).toMatchObject({ inventoryReservationState: 'converted' });
    expect(claimed).not.toHaveProperty('inventoryReservationFailureCode');
    // A second claim finds nothing to claim.
    const again = await Booking.findOneAndUpdate(
      { _id: id, inventoryReservationState: 'pending_conversion' },
      [{ $set: { inventoryReservationState: 'converted' } }],
      { returnDocument: 'after', updatePipeline: true },
    );
    expect(again).toBeNull();
  });
});
