import { currentBookingDeadline } from './currentBookingCutoff';
import { departureAdmissionTime, DepartureAdmissionError, type PaymentSuccessProof } from '@/lib/checkout/departureAdmission';
import { randomUUID } from 'node:crypto';
import type { Types } from 'mongoose';
import Booking from '@/lib/models/Booking';
import CheckoutInventoryHold from '@/lib/models/CheckoutInventoryHold';
import CheckoutInventoryLease from '@/lib/models/CheckoutInventoryLease';
import { assertRevenuePriceTargetSellable, readPaidDepartureCapacity } from '@/lib/revenue/sellableDeparture';
import { normalizePriceDate } from '@/lib/revenue/pricingResolver';
import { paidTenantValue } from '@/lib/tenant/paidTenant';

export interface InventoryHoldCartItem {
  bookingCutoffMinutes?: number;
  _id?: unknown;
  id?: unknown;
  selectedDate?: string;
  selectedTime?: string;
  quantity?: number;
  childQuantity?: number;
  infantQuantity?: number;
  selectedBookingOption?: { pricingKey?: string };
}

export interface InventoryAvailabilitySnapshot {
  tenantId: 'default';
  tourId: string;
  date: string;
  time: string;
  optionKey: string;
  requestedGuests: number;
  startsAtUtc: string;
  bookingClosesAtUtc?: string;
  capacity: number;
  booked: number;
  activeHeld: number;
  available: number;
  availableAfterHold: number;
}

export interface InventoryHoldCommerceContext {
  contractVersion: string;
  quoteVersion: string;
  targetBinding: string;
  checkoutAttemptId: string;
  paymentAmountMinor: number;
  paymentCurrency: 'usd';
}

export class InventoryHoldError extends Error {
  status = 409;
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'InventoryHoldError';
  }
}

type InventoryTarget = {
  tenantId: string;
  tourId: string;
  date: string;
  time: string;
  optionKey: string;
  guests: number;
};

type HoldRow = {
  _id: Types.ObjectId;
  reservationKey: string;
  commerceContractVersion?: string;
  commerceQuoteVersion?: string;
  commerceTargetBinding?: string;
  checkoutAttemptId?: string;
  paymentAmountMinor?: number;
  paymentCurrency?: string;
  paymentIntentId?: string;
  itemIndex: number;
  tourId: Types.ObjectId;
  dateString: string;
  time: string;
  optionKey: string;
  guests: number;
  state: 'active' | 'converted' | 'released' | 'expired';
  expiresAt: Date;
  convertedBookingId?: Types.ObjectId;
};

const CLEANUP_MS = 30 * 24 * 60 * 60 * 1000;

function holdDurationMs(overrideMinutes?: number) {
  if (overrideMinutes !== undefined) {
    if (!Number.isInteger(overrideMinutes) || overrideMinutes < 5 || overrideMinutes > 60) {
      throw new InventoryHoldError('INVALID_INVENTORY_HOLD_DURATION', 'Inventory hold duration is invalid.');
    }
    return overrideMinutes * 60 * 1000;
  }
  const configured = Number(process.env.CHECKOUT_INVENTORY_HOLD_MINUTES || 20);
  const minutes = Number.isFinite(configured) ? Math.max(5, Math.min(60, configured)) : 20;
  return minutes * 60 * 1000;
}

function targetFor(item: InventoryHoldCartItem, tenantId = 'default'): InventoryTarget {
  const tourId = String(item._id || item.id || '');
  const date = String(item.selectedDate || '');
  const time = String(item.selectedTime || '');
  const optionKey = String(item.selectedBookingOption?.pricingKey || '');
  const guests = Number(item.quantity || 0) + Number(item.childQuantity || 0) + Number(item.infantQuantity || 0);
  if (!/^[a-f0-9]{24}$/i.test(tourId)
    || !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
    || !optionKey
    || !Number.isInteger(guests)
    || guests < 1
    || guests > 50) {
    throw new InventoryHoldError('INVALID_INVENTORY_TARGET', 'Select a valid departure, option, and guest count.');
  }
  return { tenantId: paidTenantValue(tenantId), tourId, date, time, optionKey, guests };
}

function scopeKey(target: Pick<InventoryTarget, 'tenantId' | 'tourId' | 'date' | 'time'>) {
  return `${target.tenantId}:${target.tourId}:${target.date}:${target.time}`;
}

export function assertInventoryCapacity(input: {
  capacity: number;
  booked: number;
  activeHeld: number;
  requested: number;
}) {
  const capacity = Number(input.capacity);
  const booked = Math.max(0, Number(input.booked));
  const activeHeld = Math.max(0, Number(input.activeHeld));
  const requested = Number(input.requested);
  if (![capacity, booked, activeHeld, requested].every(Number.isFinite) || requested <= 0) {
    throw new InventoryHoldError('INVALID_INVENTORY_CAPACITY', 'Inventory capacity data is invalid.');
  }
  const available = Math.max(0, capacity - booked - activeHeld);
  if (requested > available) {
    throw new InventoryHoldError('INVENTORY_UNAVAILABLE', 'The selected departure no longer has enough unreserved capacity.');
  }
  return { availableBefore: available, availableAfter: available - requested };
}

const wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function acquireCheckoutInventoryLease(key: string, ttlMs = 60_000) {
  if (!/^[A-Za-z0-9:._-]{1,300}$/.test(key)) {
    throw new InventoryHoldError('INVALID_INVENTORY_LEASE', 'Inventory lease scope is invalid.');
  }
  const token = randomUUID();
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const now = new Date();
    try {
      const lease = await CheckoutInventoryLease.findOneAndUpdate(
        {
          scopeKey: key,
          $or: [
            { leaseExpiresAt: { $lte: now } },
            { leaseExpiresAt: { $exists: false } },
            { leaseToken: token },
          ],
        },
        {
          $set: {
            leaseToken: token,
            leaseExpiresAt: new Date(now.getTime() + Math.max(5_000, Math.min(120_000, ttlMs))),
            cleanupAt: new Date(now.getTime() + CLEANUP_MS),
          },
          $setOnInsert: { scopeKey: key },
        },
        { upsert: true, returnDocument: 'after' },
      ).lean<{ leaseToken?: string } | null>();
      if (lease?.leaseToken === token) {
        return token;
      }
    } catch (error: unknown) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
    await wait(15 + attempt * 2);
  }
  throw new InventoryHoldError('INVENTORY_BUSY', 'Inventory is busy. Retry the checkout.');
}

export async function releaseCheckoutInventoryLease(key: string, token: string) {
  await CheckoutInventoryLease.updateOne(
    { scopeKey: key, leaseToken: token },
    { $unset: { leaseToken: 1 }, $set: { leaseExpiresAt: new Date(0) } },
  ).catch(() => undefined);
}

/** Fencing check: refuse to act on work whose lease has lapsed or moved on. */
export async function assertCheckoutInventoryLeaseHeld(key: string, token: string) {
  const held = await CheckoutInventoryLease.exists({
    scopeKey: key,
    leaseToken: token,
    leaseExpiresAt: { $gt: new Date() },
  });
  if (!held) {
    throw new InventoryHoldError('INVENTORY_BUSY', 'Checkout took too long to prepare. Please try again.');
  }
}

async function withInventoryLease<T>(target: InventoryTarget, work: () => Promise<T>) {
  const key = scopeKey(target);
  const token = await acquireCheckoutInventoryLease(key);
  try {
    return await work();
  } finally {
    await releaseCheckoutInventoryLease(key, token);
  }
}

/**
 * Serialize an operator reschedule with checkout holds for the destination
 * departure. Existing booking guests are credited back only when the booking
 * already occupies that exact departure; all active checkout holds still count.
 */
export async function withBookingInventoryCapacity<T>(input: {
  bookingId: string;
  current: InventoryHoldCartItem;
  next: InventoryHoldCartItem;
  work: () => Promise<T>;
}) {
  if (!/^[a-f0-9]{24}$/i.test(input.bookingId)) {
    throw new InventoryHoldError('INVALID_BOOKING_INVENTORY', 'Booking inventory identity is invalid.');
  }
  const current = targetFor(input.current);
  const next = targetFor(input.next);
  return withInventoryLease(next, async () => {
    let evidence;
    try {
      evidence = await assertRevenuePriceTargetSellable({
        tenantId: next.tenantId,
        tourId: next.tourId,
        optionKey: next.optionKey,
        date: next.date,
        time: next.time,
      });
    } catch (error: unknown) {
      const code = error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || 'DEPARTURE_UNAVAILABLE')
        : 'DEPARTURE_UNAVAILABLE';
      throw new InventoryHoldError(
        code,
        error instanceof Error ? error.message : 'The requested departure is unavailable.',
      );
    }
    const held = await activeHeldGuests(next);
    const sameDeparture = current.tourId === next.tourId
      && current.date === next.date
      && current.time === next.time;
    assertInventoryCapacity({
      capacity: evidence.capacity,
      booked: Math.max(0, evidence.booked - (sameDeparture ? current.guests : 0)),
      activeHeld: held,
      requested: next.guests,
    });
    return input.work();
  });
}

function sameTarget(hold: HoldRow, target: InventoryTarget) {
  return String(hold.tourId) === target.tourId
    && hold.dateString === target.date
    && hold.time === target.time
    && hold.optionKey === target.optionKey
    && Number(hold.guests) === target.guests;
}

function validCommerceContext(context: InventoryHoldCommerceContext): boolean {
  return /^[A-Za-z0-9._-]{1,100}$/.test(context.contractVersion)
    && /^mqv1_[a-f0-9]{64}$/.test(context.quoteVersion)
    && /^[a-f0-9]{64}$/.test(context.targetBinding)
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(context.checkoutAttemptId)
    && Number.isSafeInteger(context.paymentAmountMinor)
    && context.paymentAmountMinor > 0
    && context.paymentCurrency === 'usd';
}

function sameCommerceContext(hold: HoldRow, context: InventoryHoldCommerceContext): boolean {
  return hold.commerceContractVersion === context.contractVersion
    && hold.commerceQuoteVersion === context.quoteVersion
    && hold.commerceTargetBinding === context.targetBinding
    && hold.checkoutAttemptId === context.checkoutAttemptId
    && Number(hold.paymentAmountMinor) === context.paymentAmountMinor
    && hold.paymentCurrency === context.paymentCurrency;
}

async function activeHeldGuests(target: InventoryTarget, excludeId?: Types.ObjectId) {
  const query: Record<string, unknown> = {
    tenantId: target.tenantId,
    tourId: target.tourId,
    date: normalizePriceDate(target.date),
    time: target.time,
    state: 'active',
    expiresAt: { $gt: new Date() },
  };
  if (excludeId) query._id = { $ne: excludeId };
  const rows = await CheckoutInventoryHold.find(query).select('guests').lean<Array<{ guests?: number }>>();
  return rows.reduce((total, row) => total + Math.max(0, Number(row.guests || 0)), 0);
}

/**
 * Read availability through the same departure resolver, active-hold query,
 * and distributed inventory lease used by checkout. This is the only safe
 * availability snapshot for a channel that is about to offer a hold.
 */
export async function inspectInventoryAvailability(item: InventoryHoldCartItem): Promise<InventoryAvailabilitySnapshot> {
  // This public snapshot is the flagship mobile contract. Other inventory
  // helpers accept an explicit tenant for shared Stripe fulfilment, but this
  // route must never widen beyond the default EEO tenant.
  const target: InventoryTarget & {tenantId: 'default'} = {
    ...targetFor(item),
    tenantId: 'default',
  };
  return withInventoryLease(target, async () => {
    let evidence;
    try {
      evidence = await assertRevenuePriceTargetSellable({
        tourId: target.tourId,
        optionKey: target.optionKey,
        date: target.date,
        time: target.time,
      });
    } catch (error: unknown) {
      const code = error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || 'DEPARTURE_UNAVAILABLE')
        : 'DEPARTURE_UNAVAILABLE';
      throw new InventoryHoldError(
        code,
        error instanceof Error ? error.message : 'The requested departure is unavailable.',
      );
    }
    const activeHeld = await activeHeldGuests(target);
    const capacity = assertInventoryCapacity({
      capacity: evidence.capacity,
      booked: evidence.booked,
      activeHeld,
      requested: target.guests,
    });
    return {
      ...target,
      requestedGuests: target.guests,
      startsAtUtc: evidence.startsAtUtc,
      bookingClosesAtUtc: evidence.bookingClosesAtUtc,
      capacity: evidence.capacity,
      booked: evidence.booked,
      activeHeld,
      available: capacity.availableBefore,
      availableAfterHold: capacity.availableAfter,
    };
  });
}

async function reserveOne(
  reservationKey: string,
  item: InventoryHoldCartItem,
  itemIndex: number,
  commerceContext?: InventoryHoldCommerceContext,
  holdMinutes?: number,
) {
  const target = targetFor(item);
  return withInventoryLease(target, async () => {
    const existing = await CheckoutInventoryHold.findOne({
      tenantId: target.tenantId,
      reservationKey,
      itemIndex,
    }).lean<HoldRow | null>();
    if (existing && !sameTarget(existing, target)) {
      throw new InventoryHoldError('INVENTORY_IDEMPOTENCY_CONFLICT', 'The reservation key is already bound to different inventory.');
    }
    if (existing && commerceContext && !sameCommerceContext(existing, commerceContext)) {
      throw new InventoryHoldError('INVENTORY_IDEMPOTENCY_CONFLICT', 'The reservation key is already bound to different commerce evidence.');
    }
    if (existing?.state === 'converted') return existing;
    await currentBookingDeadline(target);
    // A retry must return the original hold window, not extend inventory
    // indefinitely every time a client repeats the same idempotent request.
    if (existing?.state === 'active' && new Date(existing.expiresAt).getTime() > Date.now()) return existing;

    const evidence = await assertRevenuePriceTargetSellable({
      tenantId: target.tenantId,
      tourId: target.tourId,
      optionKey: target.optionKey,
      date: target.date,
      time: target.time,
    });
    const held = await activeHeldGuests(target, existing?._id);
    assertInventoryCapacity({
      capacity: evidence.capacity,
      booked: evidence.booked,
      activeHeld: held,
      requested: target.guests,
    });

    await currentBookingDeadline(target);
    const now = new Date();
    return CheckoutInventoryHold.findOneAndUpdate(
      { tenantId: target.tenantId, reservationKey, itemIndex },
      {
        $set: {
          tourId: target.tourId,
          date: normalizePriceDate(target.date),
          dateString: target.date,
          time: target.time,
          optionKey: target.optionKey,
          guests: target.guests,
          ...(commerceContext ? {
            commerceContractVersion: commerceContext.contractVersion,
            commerceQuoteVersion: commerceContext.quoteVersion,
            commerceTargetBinding: commerceContext.targetBinding,
            checkoutAttemptId: commerceContext.checkoutAttemptId,
            paymentAmountMinor: commerceContext.paymentAmountMinor,
            paymentCurrency: commerceContext.paymentCurrency,
          } : {}),
          state: 'active',
          expiresAt: new Date(now.getTime() + holdDurationMs(holdMinutes)),
          reservedAt: now,
          cleanupAt: new Date(now.getTime() + CLEANUP_MS),
        },
        $unset: {
          // Released/expired reservations may be retried with a new provider
          // intent. Never carry the old payment binding into the reactivated
          // hold; converted holds return above and are never cleared here.
          paymentIntentId: 1,
          releaseReason: 1,
          releasedAt: 1,
          convertedAt: 1,
          convertedBookingId: 1,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
  });
}

export async function createInventoryHolds(input: {
  reservationKey: string;
  cart: InventoryHoldCartItem[];
  commerceContext?: InventoryHoldCommerceContext;
  holdMinutes?: number;
}) {
  if (!/^[a-f0-9]{64}$/i.test(input.reservationKey)
    || !Array.isArray(input.cart)
    || input.cart.length === 0
    || input.cart.length > 10
    || (input.commerceContext !== undefined && !validCommerceContext(input.commerceContext))
    || (input.holdMinutes !== undefined
      && (!Number.isInteger(input.holdMinutes) || input.holdMinutes < 5 || input.holdMinutes > 60))) {
    throw new InventoryHoldError('INVALID_INVENTORY_RESERVATION', 'Inventory reservation input is invalid.');
  }
  const holds = [];
  try {
    for (let itemIndex = 0; itemIndex < input.cart.length; itemIndex += 1) {
      holds.push(await reserveOne(
        input.reservationKey,
        input.cart[itemIndex],
        itemIndex,
        input.commerceContext,
        input.holdMinutes,
      ));
    }
    return holds;
  } catch (error) {
    await releaseInventoryHolds({ reservationKey: input.reservationKey, reason: 'reservation_failed' });
    throw error;
  }
}

/**
 * Atomically bind a paid provider intent and consume one capability-backed
 * reservation. The departure lease keeps conversion serialized with new holds;
 * the durable Booking already counts capacity before the active hold disappears.
 */
export async function commitInventoryReservationHold(input: {
  reservationKey: string;
  paymentIntentId: string;
  itemIndex: number;
  bookingId: Types.ObjectId;
  item: InventoryHoldCartItem;
  commerceContext: InventoryHoldCommerceContext;
}) {
  if (!/^[a-f0-9]{64}$/i.test(input.reservationKey)
    || !/^pi_[A-Za-z0-9_]+$/.test(input.paymentIntentId)
    || !Number.isInteger(input.itemIndex)
    || input.itemIndex < 0
    || !validCommerceContext(input.commerceContext)) {
    throw new InventoryHoldError('INVALID_INVENTORY_COMMIT', 'Inventory commit input is invalid.');
  }
  const target = targetFor(input.item);
  return withInventoryLease(target, async () => {
    const hold = await CheckoutInventoryHold.findOne({
      tenantId: target.tenantId,
      reservationKey: input.reservationKey,
      itemIndex: input.itemIndex,
    }).lean<HoldRow | null>();
    if (!hold) throw new InventoryHoldError('INVENTORY_HOLD_MISSING', 'The inventory hold is missing.');
    if (!sameTarget(hold, target) || !sameCommerceContext(hold, input.commerceContext)) {
      throw new InventoryHoldError('INVENTORY_COMMIT_CONFLICT', 'The inventory hold does not match the paid commerce evidence.');
    }
    if (hold.paymentIntentId && hold.paymentIntentId !== input.paymentIntentId) {
      throw new InventoryHoldError('INVENTORY_PAYMENT_CONFLICT', 'Inventory is already bound to a different payment.');
    }
    if (hold.state === 'converted') {
      if (String(hold.convertedBookingId) !== String(input.bookingId)
        || hold.paymentIntentId !== input.paymentIntentId) {
        throw new InventoryHoldError('INVENTORY_CONVERSION_CONFLICT', 'Inventory was converted to a different payment or booking.');
      }
      return { hold, alreadyCommitted: true as const };
    }
    const now = new Date();
    if (hold.state !== 'active' || new Date(hold.expiresAt).getTime() <= now.getTime()) {
      throw new InventoryHoldError('INVENTORY_HOLD_INACTIVE', 'The paid inventory hold is no longer active.');
    }
    const converted = await CheckoutInventoryHold.findOneAndUpdate(
      {
        _id: hold._id,
        state: 'active',
        expiresAt: { $gt: now },
        $or: [
          { paymentIntentId: { $exists: false } },
          { paymentIntentId: input.paymentIntentId },
        ],
      },
      {
        $set: {
          paymentIntentId: input.paymentIntentId,
          state: 'converted',
          convertedBookingId: input.bookingId,
          convertedAt: now,
          cleanupAt: new Date(now.getTime() + CLEANUP_MS),
        },
      },
      { returnDocument: 'after' },
    );
    if (!converted) {
      throw new InventoryHoldError('INVENTORY_COMMIT_CONFLICT', 'The inventory hold was changed by another commit.');
    }
    return { hold: converted, alreadyCommitted: false as const };
  });
}

/**
 * Recover a paid booking after its signed client capability and original hold
 * window expired. The private mobile bridge must verify Stripe and claim the
 * exact booking before calling this function. The durable reservation key,
 * target, commerce evidence, payment and booking bindings are all rechecked
 * under the same departure lease before the expired row can be converted.
 *
 * Capacity is intentionally not re-added here: the durable Pending paid
 * booking already participates in the canonical booked count.
 */
export async function recoverPaidInventoryReservationHold(input: {
  reservationKey: string;
  paymentIntentId: string;
  itemIndex: number;
  bookingId: Types.ObjectId;
  item: InventoryHoldCartItem;
  commerceContext: InventoryHoldCommerceContext;
}) {
  if (!/^[a-f0-9]{64}$/i.test(input.reservationKey)
    || !/^pi_[A-Za-z0-9_]+$/.test(input.paymentIntentId)
    || !Number.isInteger(input.itemIndex)
    || input.itemIndex < 0
    || !validCommerceContext(input.commerceContext)) {
    throw new InventoryHoldError('INVALID_INVENTORY_RECOVERY', 'Paid inventory recovery input is invalid.');
  }
  const target = targetFor(input.item);
  return withInventoryLease(target, async () => {
    const hold = await CheckoutInventoryHold.findOne({
      tenantId: target.tenantId,
      reservationKey: input.reservationKey,
      itemIndex: input.itemIndex,
    }).lean<HoldRow | null>();
    if (!hold) throw new InventoryHoldError('INVENTORY_HOLD_MISSING', 'The paid inventory hold is missing.');
    if (!sameTarget(hold, target) || !sameCommerceContext(hold, input.commerceContext)) {
      throw new InventoryHoldError('INVENTORY_RECOVERY_CONFLICT', 'The paid inventory hold does not match its durable commerce evidence.');
    }
    if (hold.paymentIntentId && hold.paymentIntentId !== input.paymentIntentId) {
      throw new InventoryHoldError('INVENTORY_PAYMENT_CONFLICT', 'Inventory is already bound to a different payment.');
    }
    if (hold.state === 'converted') {
      if (String(hold.convertedBookingId) !== String(input.bookingId)
        || hold.paymentIntentId !== input.paymentIntentId) {
        throw new InventoryHoldError('INVENTORY_CONVERSION_CONFLICT', 'Inventory was converted to a different payment or booking.');
      }
      return { hold, alreadyCommitted: true as const };
    }
    const now = new Date();
    const recovered = await CheckoutInventoryHold.findOneAndUpdate(
      {
        _id: hold._id,
        state: { $in: ['active', 'expired', 'released'] },
        $or: [
          { paymentIntentId: { $exists: false } },
          { paymentIntentId: input.paymentIntentId },
        ],
      },
      {
        $set: {
          paymentIntentId: input.paymentIntentId,
          state: 'converted',
          convertedBookingId: input.bookingId,
          convertedAt: now,
          cleanupAt: new Date(now.getTime() + CLEANUP_MS),
        },
        $unset: { releaseReason: 1, releasedAt: 1 },
      },
      { returnDocument: 'after' },
    );
    if (!recovered) {
      throw new InventoryHoldError('INVENTORY_RECOVERY_CONFLICT', 'The paid inventory hold changed during recovery.');
    }
    return { hold: recovered, alreadyCommitted: false as const };
  });
}

export async function bindInventoryHoldsToPayment(reservationKey: string, paymentIntentId: string) {
  if (!/^[a-f0-9]{64}$/i.test(reservationKey) || !/^pi_[A-Za-z0-9_]+$/.test(paymentIntentId)) {
    throw new InventoryHoldError('INVALID_INVENTORY_PAYMENT', 'Inventory payment binding is invalid.');
  }
  const conflicting = await CheckoutInventoryHold.exists({
    tenantId: 'default',
    reservationKey,
    paymentIntentId: { $exists: true, $ne: paymentIntentId },
  });
  if (conflicting) {
    throw new InventoryHoldError('INVENTORY_PAYMENT_CONFLICT', 'Inventory is already bound to a different payment.');
  }
  const result = await CheckoutInventoryHold.updateMany(
    { tenantId: 'default', reservationKey, state: 'active' },
    { $set: { paymentIntentId } },
  );
  if (result.matchedCount === 0) {
    const alreadyBound = await CheckoutInventoryHold.countDocuments({
      tenantId: 'default',
      reservationKey,
      paymentIntentId,
      state: 'converted',
    });
    if (alreadyBound > 0) return alreadyBound;
    throw new InventoryHoldError('INVENTORY_HOLD_MISSING', 'No active inventory hold exists for this payment.');
  }
  return result.matchedCount;
}

/** How long one reservation may be carried across replacement checkout pages. */
export const MAX_CHECKOUT_HOLD_CARRY_MS = 2 * 60 * 60 * 1000;

/**
 * Keep a reservation's active holds alive until `until`, so a hosted checkout
 * page never outlives the seats it pays for. Holds are only ever lengthened.
 * Returns 'stale' when a hold was taken too long ago to carry again: the caller
 * must release it and reserve afresh through the availability check.
 */
export async function coverInventoryHoldsUntil(input: {
  reservationKey: string;
  itemCount: number;
  until: Date;
  tenantId?: string;
}): Promise<'covered' | 'stale'> {
  if (!/^[a-f0-9]{64}$/i.test(input.reservationKey)
    || !Number.isInteger(input.itemCount)
    || input.itemCount < 1
    || !(input.until instanceof Date)
    || Number.isNaN(input.until.getTime())) {
    throw new InventoryHoldError('INVALID_INVENTORY_RESERVATION', 'Inventory reservation input is invalid.');
  }
  const tenantId = paidTenantValue(input.tenantId || 'default');
  const now = new Date();
  const live = { tenantId, reservationKey: input.reservationKey, state: 'active' as const, expiresAt: { $gt: now } };
  const holds = await CheckoutInventoryHold.find(live).lean<Array<{ reservedAt?: Date; createdAt?: Date }>>();
  if (holds.length !== input.itemCount) {
    throw new InventoryHoldError('INVENTORY_HOLD_MISSING', 'The reservation for this checkout has lapsed. Please try again.');
  }
  const carryFloor = now.getTime() - MAX_CHECKOUT_HOLD_CARRY_MS;
  if (holds.some((hold) => new Date(hold.reservedAt || hold.createdAt || 0).getTime() < carryFloor)) {
    return 'stale';
  }
  await CheckoutInventoryHold.updateMany(
    { ...live, expiresAt: { $gt: now, $lt: input.until } },
    { $set: { expiresAt: input.until, cleanupAt: new Date(input.until.getTime() + CLEANUP_MS) } },
  );
  // A hold that lapsed between the read and the write is not covered.
  const covered = await CheckoutInventoryHold.countDocuments({
    tenantId,
    reservationKey: input.reservationKey,
    state: 'active',
    expiresAt: { $gte: input.until },
  });
  if (covered !== input.itemCount) {
    throw new InventoryHoldError('INVENTORY_HOLD_MISSING', 'The reservation for this checkout has lapsed. Please try again.');
  }
  return 'covered';
}

export async function releaseInventoryHolds(input: {
  tenantId?: string;
  reservationKey?: string;
  paymentIntentId?: string;
  reason: string;
  /** Leave holds already bound to a payment for the payment webhook to settle. */
  onlyUnbound?: boolean;
}) {
  if (!input.reservationKey && !input.paymentIntentId) return 0;
  const tenantId = paidTenantValue(input.tenantId || 'default');
  const now = new Date();
  const result = await CheckoutInventoryHold.updateMany(
    {
      tenantId,
      state: 'active',
      ...(input.reservationKey ? { reservationKey: input.reservationKey } : {}),
      ...(input.paymentIntentId ? { paymentIntentId: input.paymentIntentId } : {}),
      ...(input.onlyUnbound && !input.paymentIntentId ? { paymentIntentId: { $exists: false } } : {}),
    },
    {
      $set: {
        state: 'released',
        releaseReason: input.reason,
        releasedAt: now,
        cleanupAt: new Date(now.getTime() + CLEANUP_MS),
      },
    },
  );
  return result.modifiedCount;
}

async function ensureOneForPayment(input: {
  paymentSuccess?: PaymentSuccessProof;
  tenantId: string;
  paymentIntentId: string;
  reservationKey: string;
  item: InventoryHoldCartItem;
  itemIndex: number;
  singleItemPayment: boolean;
}) {
  const target = targetFor(input.item, input.tenantId);
  return withInventoryLease(target, async () => {
    const booking = await Booking.findOne({
      paymentId: input.paymentIntentId,
      ...(input.singleItemPayment ? { $or: [{ paymentItemIndex: 0 }, { paymentItemIndex: null }] } : { paymentItemIndex: input.itemIndex }),
    }).select('_id tenantId status paymentStatus tour dateString time').lean<{ _id: Types.ObjectId; tenantId?: string; status?: string; paymentStatus?: string; tour?: unknown; dateString?: string; time?: string } | null>();
    if (booking && ((booking.tenantId && booking.tenantId !== 'default' && booking.tenantId !== target.tenantId) || String(booking.tour) !== target.tourId || booking.dateString !== target.date || booking.time !== target.time)) {
      throw new InventoryHoldError('INVENTORY_PAYMENT_CONFLICT', 'The existing booking does not match the charged departure.');
    }
    let hold = await CheckoutInventoryHold.findOne({
      tenantId: target.tenantId,
      itemIndex: input.itemIndex,
      $or: [{ paymentIntentId: input.paymentIntentId }, { reservationKey: input.reservationKey }],
    }).lean<HoldRow | null>();
    if (hold?.paymentIntentId && hold.paymentIntentId !== input.paymentIntentId) {
      throw new InventoryHoldError('INVENTORY_PAYMENT_CONFLICT', 'Inventory is already bound to a different payment.');
    }
    if (hold && !sameTarget(hold, target)) {
      throw new InventoryHoldError('INVENTORY_PAYMENT_CONFLICT', 'Payment inventory does not match the charged quote.');
    }
    if (booking) {
      if (booking.status !== 'Confirmed' && booking.status !== 'Pending') {
        throw new InventoryHoldError('PAYMENT_TIME_UNPROVEN', 'The existing booking state needs reconciliation.');
      }
      if (booking.status !== 'Confirmed' || booking.paymentStatus !== 'paid') {
        try {
          departureAdmissionTime({ date: target.date, time: target.time, bookingCutoffMinutes: input.item.bookingCutoffMinutes, paymentIntentId: input.paymentIntentId,
            reservationKey: input.reservationKey, paymentSuccess: input.paymentSuccess });
        } catch (error) {
          if (error instanceof DepartureAdmissionError) throw new InventoryHoldError(error.code, error.message);
          throw error;
        }
      }
      const now = new Date();
      hold = await CheckoutInventoryHold.findOneAndUpdate(
        hold ? { _id: hold._id } : {
          tenantId: target.tenantId,
          reservationKey: input.reservationKey,
          itemIndex: input.itemIndex,
        },
        {
          $set: {
            paymentIntentId: input.paymentIntentId,
            tourId: target.tourId,
            date: normalizePriceDate(target.date),
            dateString: target.date,
            time: target.time,
            optionKey: target.optionKey,
            guests: target.guests,
            state: 'converted',
            convertedBookingId: booking._id,
            convertedAt: now,
            expiresAt: now,
            cleanupAt: new Date(now.getTime() + CLEANUP_MS),
          },
          $unset: { releaseReason: 1, releasedAt: 1 },
        },
        { upsert: true, returnDocument: 'after' },
      ).lean<HoldRow | null>();
      return hold;
    }
    try {
      departureAdmissionTime({ date: target.date, time: target.time, bookingCutoffMinutes: input.item.bookingCutoffMinutes,
        paymentIntentId: input.paymentIntentId, reservationKey: input.reservationKey,
        paymentSuccess: input.paymentSuccess });
    } catch (error) {
      if (error instanceof DepartureAdmissionError) throw new InventoryHoldError(error.code, error.message);
      throw error;
    }
    if (hold?.state === 'active' && new Date(hold.expiresAt).getTime() > Date.now()) return hold;

    let evidence;
    try {
      evidence = input.paymentSuccess
        ? await readPaidDepartureCapacity(target)
        : await assertRevenuePriceTargetSellable({
          tenantId: target.tenantId, tourId: target.tourId, optionKey: target.optionKey, date: target.date, time: target.time,
        });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'PAYMENT_TIME_UNPROVEN') {
        throw new InventoryHoldError('PAYMENT_TIME_UNPROVEN', 'The paid departure capacity needs reconciliation.');
      }
      throw error;
    }
    const held = await activeHeldGuests(target, hold?._id);
    assertInventoryCapacity({
      capacity: evidence.capacity,
      booked: evidence.booked,
      activeHeld: held,
      requested: target.guests,
    });
    try {
      departureAdmissionTime({ date: target.date, time: target.time, bookingCutoffMinutes: input.item.bookingCutoffMinutes,
        paymentIntentId: input.paymentIntentId, reservationKey: input.reservationKey, paymentSuccess: input.paymentSuccess });
    } catch (error) {
      if (error instanceof DepartureAdmissionError) throw new InventoryHoldError(error.code, error.message);
      throw error;
    }
    const now = new Date();
    hold = await CheckoutInventoryHold.findOneAndUpdate(
      hold ? { _id: hold._id } : {
        tenantId: target.tenantId,
        reservationKey: input.reservationKey,
        itemIndex: input.itemIndex,
      },
      {
        $set: {
          paymentIntentId: input.paymentIntentId,
          tourId: target.tourId,
          date: normalizePriceDate(target.date),
          dateString: target.date,
          time: target.time,
          optionKey: target.optionKey,
          guests: target.guests,
          state: 'active',
          expiresAt: new Date(now.getTime() + 5 * 60 * 1000),
          cleanupAt: new Date(now.getTime() + CLEANUP_MS),
        },
        $unset: { releaseReason: 1, releasedAt: 1 },
      },
      { upsert: true, returnDocument: 'after' },
    ).lean<HoldRow | null>();
    return hold;
  });
}

export async function ensureInventoryHoldsForPayment(input: {
  paymentSuccess?: PaymentSuccessProof;
  departureDeadlinesUtc?: number[];
  tenantId?: string;
  paymentIntentId: string;
  reservationKey: string;
  cart: InventoryHoldCartItem[];
}) {
  if (!/^pi_[A-Za-z0-9_]+$/.test(input.paymentIntentId)
    || !/^[a-f0-9]{64}$/i.test(input.reservationKey)
    || !Array.isArray(input.cart)
    || input.cart.length === 0
    || input.cart.length > 10) {
    throw new InventoryHoldError('INVALID_INVENTORY_PAYMENT', 'Paid inventory input is invalid.');
  }
  if (input.departureDeadlinesUtc !== undefined && (!input.paymentSuccess
    || input.departureDeadlinesUtc.length !== input.cart.length
    || !input.departureDeadlinesUtc.every(value => Number.isSafeInteger(value) && value > 0 && Number.isFinite(new Date(value).getTime())))) {
    throw new InventoryHoldError('PAYMENT_TIME_UNPROVEN', 'The paid departure deadlines could not be verified.');
  }
  const holds = [];
  const tenantId = paidTenantValue(input.tenantId || 'default');
  for (let itemIndex = 0; itemIndex < input.cart.length; itemIndex += 1) {
    holds.push(await ensureOneForPayment({ ...input,
      paymentSuccess: input.paymentSuccess ? { ...input.paymentSuccess, departureDeadlineUtc: input.departureDeadlinesUtc?.[itemIndex] } : undefined,
      tenantId, item: input.cart[itemIndex], itemIndex, singleItemPayment: input.cart.length === 1 }));
  }
  return holds;
}

export async function convertInventoryHold(input: {
  tenantId?: string;
  paymentIntentId: string;
  itemIndex: number;
  bookingId: Types.ObjectId;
}) {
  const tenantId = paidTenantValue(input.tenantId || 'default');
  const hold = await CheckoutInventoryHold.findOne({
    tenantId,
    paymentIntentId: input.paymentIntentId,
    itemIndex: input.itemIndex,
  });
  if (!hold) throw new InventoryHoldError('INVENTORY_HOLD_MISSING', 'The paid inventory hold is missing.');
  if (hold.state === 'converted') {
    if (String(hold.convertedBookingId) !== String(input.bookingId)) {
      throw new InventoryHoldError('INVENTORY_CONVERSION_CONFLICT', 'Inventory was converted to a different booking.');
    }
    return hold;
  }
  if (hold.state !== 'active') {
    throw new InventoryHoldError('INVENTORY_HOLD_INACTIVE', 'The paid inventory hold is not active.');
  }
  const converted = await CheckoutInventoryHold.findOneAndUpdate(
    { _id: hold._id, state: 'active' },
    {
      $set: {
        state: 'converted',
        convertedBookingId: input.bookingId,
        convertedAt: new Date(),
        cleanupAt: new Date(Date.now() + CLEANUP_MS),
      },
    },
    { returnDocument: 'after' },
  );
  if (!converted) throw new InventoryHoldError('INVENTORY_HOLD_INACTIVE', 'The paid inventory hold is not active.');
  return converted;
}

export async function convertInventoryReservationHold(input: {
  reservationKey: string;
  itemIndex: number;
  bookingId: Types.ObjectId;
}) {
  if (!/^[a-f0-9]{64}$/i.test(input.reservationKey)) {
    throw new InventoryHoldError('INVALID_INVENTORY_RESERVATION', 'Inventory reservation input is invalid.');
  }
  const hold = await CheckoutInventoryHold.findOne({
    tenantId: 'default',
    reservationKey: input.reservationKey,
    itemIndex: input.itemIndex,
  });
  if (!hold) throw new InventoryHoldError('INVENTORY_HOLD_MISSING', 'The inventory hold is missing.');
  if (hold.state === 'converted') {
    if (String(hold.convertedBookingId) !== String(input.bookingId)) {
      throw new InventoryHoldError('INVENTORY_CONVERSION_CONFLICT', 'Inventory was converted to a different booking.');
    }
    return hold;
  }
  const converted = await CheckoutInventoryHold.findOneAndUpdate(
    { _id: hold._id, state: 'active' },
    {
      $set: {
        state: 'converted',
        convertedBookingId: input.bookingId,
        convertedAt: new Date(),
        cleanupAt: new Date(Date.now() + CLEANUP_MS),
      },
    },
    { returnDocument: 'after' },
  );
  if (!converted) throw new InventoryHoldError('INVENTORY_HOLD_INACTIVE', 'The inventory hold is not active.');
  return converted;
}

export async function expireInventoryHolds(paymentIntentId: string) {
  const now = new Date();
  const result = await CheckoutInventoryHold.updateMany(
    { tenantId: 'default', paymentIntentId, state: 'active', expiresAt: { $lte: now } },
    {
      $set: {
        state: 'expired',
        releaseReason: 'hold_expired',
        releasedAt: now,
        cleanupAt: new Date(now.getTime() + CLEANUP_MS),
      },
    },
  );
  return result.modifiedCount;
}

export async function expiredInventoryPaymentIds(limit = 100) {
  const rows = await CheckoutInventoryHold.find({
    tenantId: 'default',
    state: 'active',
    expiresAt: { $lte: new Date() },
    paymentIntentId: { $type: 'string' },
  }).select('paymentIntentId').limit(Math.max(1, Math.min(500, Math.floor(limit)))).lean<Array<{ paymentIntentId?: string }>>();
  return Array.from(new Set(rows.map((row) => row.paymentIntentId).filter((value): value is string => Boolean(value))));
}

export async function expireUnboundInventoryHolds() {
  const now = new Date();
  const result = await CheckoutInventoryHold.updateMany(
    {
      tenantId: 'default',
      state: 'active',
      expiresAt: { $lte: now },
      paymentIntentId: { $exists: false },
    },
    {
      $set: {
        state: 'expired',
        releaseReason: 'unbound_hold_expired',
        releasedAt: now,
        cleanupAt: new Date(now.getTime() + CLEANUP_MS),
      },
    },
  );
  return result.modifiedCount;
}
