import mongoose, { Schema, type Model } from 'mongoose';

/**
 * A guest who asked one site to stop its trip reminders and after-trip mails. Shared with the
 * tour sites and the app's service (one database): keep the collection, the field names and the
 * way `emailHash` is made the same in all of them (lib/email/tripMailOptOut.ts).
 */
export interface TripMailOptOutDocument {
  tenantId: string;
  /** SHA-256 of the address, trimmed and in lower case. The address itself is not kept here. */
  emailHash: string;
  createdAt: Date;
}

const TripMailOptOutSchema = new Schema<TripMailOptOutDocument>(
  {
    tenantId: { type: String, required: true, maxlength: 80 },
    emailHash: { type: String, required: true, maxlength: 64 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'tripmailoptouts' },
);
TripMailOptOutSchema.index({ tenantId: 1, emailHash: 1 }, { unique: true, name: 'trip_mail_optout_unique' });

const TripMailOptOut: Model<TripMailOptOutDocument> =
  mongoose.models.TripMailOptOut
  || mongoose.model<TripMailOptOutDocument>('TripMailOptOut', TripMailOptOutSchema);

export default TripMailOptOut;
