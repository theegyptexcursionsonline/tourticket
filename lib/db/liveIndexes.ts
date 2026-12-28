// Creates the database indexes the models declare, away from visitors.
//
// Mongoose would do this on every server start, on the connections the first visitor is waiting
// for (well over a hundred questions to a database 0.12 s away). In production that is off
// (lib/dbConnect.ts) and the five-minute housekeeping job calls this instead, once per release.
// Asking for an index that exists changes nothing.
import mongoose from 'mongoose';
import AbuseRateLimit from '@/lib/models/AbuseRateLimit';
import AdminLoginAudit from '@/lib/models/AdminLoginAudit';
import AdminMutationAudit from '@/lib/models/AdminMutationAudit';
import AttractionPage from '@/lib/models/AttractionPage';
import Availability from '@/lib/models/Availability';
import Blog from '@/lib/models/Blog';
import BlogLike from '@/lib/models/BlogLike';
import Booking from '@/lib/models/Booking';
import BookingSupportRequest from '@/lib/models/BookingSupportRequest';
import Category from '@/lib/models/Category';
import CheckoutInventoryHold from '@/lib/models/CheckoutInventoryHold';
import CheckoutInventoryLease from '@/lib/models/CheckoutInventoryLease';
import CheckoutPaymentQuote from '@/lib/models/CheckoutPaymentQuote';
import CheckoutSettings from '@/lib/models/CheckoutSettings';
import Comment from '@/lib/models/Comment';
import ContentPublishReceipt from '@/lib/models/ContentPublishReceipt';
import Destination from '@/lib/models/Destination';
import Discount from '@/lib/models/Discount';
import FoxesConnectBookingEvent from '@/lib/models/FoxesConnectBookingEvent';
import HeroSettings from '@/lib/models/HeroSettings';
import InternalLinkBlock from '@/lib/models/InternalLinkBlock';
import NewsletterConsent from '@/lib/models/NewsletterConsent';
import NewsletterProviderJob from '@/lib/models/NewsletterProviderJob';
import Otp from '@/lib/models/Otp';
import RevenueMachineNonce from '@/lib/models/RevenueMachineNonce';
import RevenuePriceExecution from '@/lib/models/RevenuePriceExecution';
import RevenuePriceOverride from '@/lib/models/RevenuePriceOverride';
import Review from '@/lib/models/Review';
import SpecialOffer from '@/lib/models/SpecialOffer';
import StopSale from '@/lib/models/StopSale';
import StopSaleLog from '@/lib/models/StopSaleLog';
import SupportIdentityHandle from '@/lib/models/SupportIdentityHandle';
import Tour from '@/lib/models/Tour';
import TripMailOptOut from '@/lib/models/TripMailOptOut';
import User from '@/lib/models/user';
import WebhookProcessingLog from '@/lib/models/WebhookProcessingLog';

interface IndexedModel {
  modelName: string;
  schema: { get(option: 'autoIndex'): unknown };
  createIndexes(): Promise<unknown>;
}

/** Every model that declares an index. A test compares this list with lib/models. */
export const INDEXED_MODELS = [
  AbuseRateLimit,
  AdminLoginAudit,
  AdminMutationAudit,
  AttractionPage,
  Availability,
  Blog,
  BlogLike,
  Booking,
  BookingSupportRequest,
  Category,
  CheckoutInventoryHold,
  CheckoutInventoryLease,
  CheckoutPaymentQuote,
  CheckoutSettings,
  Comment,
  ContentPublishReceipt,
  Destination,
  Discount,
  FoxesConnectBookingEvent,
  HeroSettings,
  InternalLinkBlock,
  NewsletterConsent,
  NewsletterProviderJob,
  Otp,
  RevenueMachineNonce,
  RevenuePriceExecution,
  RevenuePriceOverride,
  Review,
  SpecialOffer,
  StopSale,
  StopSaleLog,
  SupportIdentityHandle,
  Tour,
  TripMailOptOut,
  User,
  WebhookProcessingLog,
] as unknown as IndexedModel[];

const MARK = 'live-indexes';
let running: Promise<string[]> | null = null;

async function ensure(): Promise<string[]> {
  const refused: string[] = [];
  await Promise.all(INDEXED_MODELS.map(async (model) => {
    // These say themselves that only a reviewed migration may touch their indexes.
    if (model.schema.get('autoIndex') === false) return;
    try {
      await model.createIndexes();
    } catch (error) {
      refused.push(`${model.modelName}: ${error instanceof Error && 'codeName' in error ? String(error.codeName) : 'error'}`);
    }
  }));
  if (refused.length) console.warn('[live-indexes] Not created as declared:', refused.sort().join('; '));
  return refused;
}

/**
 * Once per release: the job runs on whichever server is free, and asking takes that server
 * several seconds. A note in the database says which release has asked already. Without a
 * release name (a local copy) it is once per server.
 *
 * Never throws: an index that cannot be created is reported, and the job's own work stands.
 */
export function ensureLiveIndexesOnce(release = process.env.COMMIT_REF): Promise<string[]> {
  running ??= (async () => {
    const notes = mongoose.connection.db?.collection<{ _id: string; release?: string }>('maintenance_notes');
    if (!release || !notes) return ensure();
    try {
      if ((await notes.findOne({ _id: MARK }))?.release === release) return [];
      const refused = await ensure();
      await notes.updateOne({ _id: MARK }, { $set: { release, refused, at: new Date() } }, { upsert: true });
      return refused;
    } catch (error) {
      console.warn('[live-indexes] Not finished:', error instanceof Error ? error.name : 'error');
      running = null;
      return [];
    }
  })();
  return running;
}
