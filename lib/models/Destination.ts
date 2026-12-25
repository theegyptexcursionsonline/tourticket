// lib/models/Destination.ts
import mongoose, { Document, Schema, models } from 'mongoose';
import { URL_TYPES, UrlType } from '@/lib/content/contentUrl';
import type { ImageMetadata } from '@/lib/content/imageMetadata';
import { ImageMetadataSchema } from '@/lib/models/schemas/ImageMetadataSchema';
import { isDefaultTenant } from '@/lib/tenant/tenantScope';
import { ParentPageSchema, breadcrumbLabelField } from '@/lib/models/contentNavigationSchema';
import { AuditActorSchema } from '@/lib/models/schemas/AuditActorSchema';
import type { AuditActor } from '@/lib/admin/auditStamp';

export interface IDestination extends Document {
  // Basic Info
  name: string;
  slug: string;
  urlType?: UrlType;
  breadcrumbLabel?: string;
  parentPage?: { id?: string; slug: string; label: string; kind: 'destination' | 'attraction' | 'category' | 'category-2' | 'landing'; href?: string } | null;
  country?: string;
  region?: string;

  // Owning tenant for multi-tenant publishing; absent = default EEO site.
  tenantId?: string;
  // Internal crash-recovery provenance; never selected in customer reads.
  contentEnginePublishReceiptId?: string;
  
  // Media
  image?: string;
  images?: string[];
  imageMetadata?: ImageMetadata[];
  
  // Descriptions
  description: string;
  longDescription?: string;
  
  // Location Data
  coordinates?: {
    lat: number;
    lng: number;
  };
  
  // Practical Information
  currency?: string;
  timezone?: string;
  bestTimeToVisit?: string;
  gettingThere?: string;
  gettingAround?: string;
  
  // Content Arrays
  highlights?: string[];
  thingsToDo?: string[];
  localCustoms?: string[];
  
  // Travel Information
  visaRequirements?: string;
  languagesSpoken?: string[];
  emergencyNumber?: string;
  
  // Climate & Weather
  averageTemperature?: {
    summer: string;
    winter: string;
  };
  climate?: string;
  weatherWarnings?: string[];
  faqs?: Array<{ question: string; answer: string }>;
  travelTips?: Array<{ title: string; content: string }>;
  bestDealTourIds?: mongoose.Types.ObjectId[];
  topTourIds?: mongoose.Types.ObjectId[];
  
  // Status & Meta
  featured?: boolean;
  isPublished?: boolean;
  archivedAt?: Date | null;
  archivedBy?: string | null;
  createdBy?: AuditActor;
  updatedBy?: AuditActor;
  tourCount?: number;
// SEO & Meta
  metaTitle?: string;
  metaDescription?: string;
  keywords?: string[];
  tags?: string[];
  
  // Timestamps
  createdAt: Date;
  updatedAt: Date;

  // Localized overrides by locale code (e.g. en, ar, de)
  translations?: Record<
    string,
    {
      name?: string;
      country?: string;
      region?: string;
      description?: string;
      longDescription?: string;
      bestTimeToVisit?: string;
      gettingThere?: string;
      gettingAround?: string;
      currency?: string;
      timezone?: string;
      climate?: string;
      visaRequirements?: string;
      languagesSpoken?: string[];
      highlights?: string[];
      thingsToDo?: string[];
      localCustoms?: string[];
      weatherWarnings?: string[];
      summerTemperature?: string;
      winterTemperature?: string;
      metaTitle?: string;
      metaDescription?: string;
      faqs?: Array<{ question?: string; answer?: string }>;
      travelTips?: Array<{ title?: string; content?: string }>;
      imageMetadata?: Array<{ url?: string; alt?: string; title?: string }>;
    }
  >;
}

const CoordinatesSchema = new Schema({
  lat: {
    type: Number,
    required: false,
  },
  lng: {
    type: Number,
    required: false,
  }
}, { _id: false });

const AverageTemperatureSchema = new Schema({
  summer: {
    type: String,
    trim: true,
  },
  winter: {
    type: String,
    trim: true,
  }
}, { _id: false });

const FaqSchema = new Schema({
  question: { type: String, required: true, trim: true, maxlength: 300 },
  answer: { type: String, required: true, trim: true, maxlength: 2000 },
}, { _id: false });

const TravelTipSchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 200 },
  content: { type: String, required: true, trim: true, maxlength: 1000 },
}, { _id: false });

const DestinationTranslationSchema = new Schema(
  {
    name: { type: String, trim: true, maxlength: 100 },
    country: { type: String, trim: true, maxlength: 100 },
    region: { type: String, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 500 },
    longDescription: { type: String, trim: true, maxlength: 2000 },
    bestTimeToVisit: { type: String, trim: true, maxlength: 200 },
    gettingThere: { type: String, trim: true, maxlength: 500 },
    gettingAround: { type: String, trim: true, maxlength: 500 },
    currency: { type: String, trim: true, uppercase: true },
    timezone: { type: String, trim: true, maxlength: 100 },
    climate: { type: String, trim: true, maxlength: 500 },
    summerTemperature: { type: String, trim: true, maxlength: 100 },
    winterTemperature: { type: String, trim: true, maxlength: 100 },
    visaRequirements: { type: String, trim: true, maxlength: 1000 },
    languagesSpoken: [{ type: String, trim: true, maxlength: 50 }],
    highlights: [{ type: String, trim: true, maxlength: 200 }],
    thingsToDo: [{ type: String, trim: true, maxlength: 300 }],
    localCustoms: [{ type: String, trim: true, maxlength: 500 }],
    metaTitle: { type: String, trim: true, maxlength: 60 },
    metaDescription: { type: String, trim: true, maxlength: 160 },
    weatherWarnings: [{ type: String, trim: true, maxlength: 300 }],
    // Repeated blocks: translated index-by-index against the English source.
    faqs: [{ question: { type: String, trim: true, maxlength: 300 }, answer: { type: String, trim: true, maxlength: 2000 } }],
    travelTips: [{ title: { type: String, trim: true, maxlength: 200 }, content: { type: String, trim: true, maxlength: 1000 } }],
    imageMetadata: [{
      url: { type: String, trim: true },
      alt: { type: String, trim: true, maxlength: 200 },
      title: { type: String, trim: true, maxlength: 200 },
    }],
  },
  { _id: false }
);

const DestinationSchema: Schema<IDestination> = new Schema({
  // Basic Info - Only name and description are required
  name: {
    type: String,
    required: [true, 'Destination name is required'],
    trim: true,
    minlength: [2, 'Name must be at least 2 characters'],
    maxlength: [100, 'Name cannot exceed 100 characters'],
    index: true,
  },
  slug: {
    type: String,
    required: [true, 'Slug is required'],
    lowercase: true,
    trim: true,
    match: [/^[a-z0-9-]+$/, 'Slug can only contain lowercase letters, numbers, and hyphens'],
    index: true,
  },
  // Owning tenant. Legacy absent/null values remain readable as the default
  // site, while every new document uses the canonical `default` sentinel.
  tenantId: {
    type: String,
    trim: true,
    default: 'default',
    index: true,
  },
  contentEnginePublishReceiptId: {
    type: String,
    trim: true,
    select: false,
  },
  // Admin-chosen public URL shape (see lib/content/contentUrl.ts).
  urlType: {
    type: String,
    enum: URL_TYPES,
    default: 'default',
  },
  breadcrumbLabel: breadcrumbLabelField,
  parentPage: { type: ParentPageSchema, default: undefined },
country: {
  type: String,
  required: false,
  trim: true,
  maxlength: [100, 'Country cannot exceed 100 characters'],
  index: true,
  validate: {
    validator: function(v: string) {
      // Only validate length if country is provided and not empty
      return !v || v.length >= 2;
    },
    message: 'Country must be at least 2 characters when provided'
  }
},
  region: {
    type: String,
    trim: true,
    maxlength: [100, 'Region cannot exceed 100 characters'],
  },
  
  // Media
  image: {
    type: String,
    required: false,
    trim: true,
  },
  images: [{
    type: String,
    trim: true,
  }],
  imageMetadata: {
    type: [ImageMetadataSchema],
    default: [],
  },
  
  description: {
    type: String,
    required: [true, 'Description is required'],
    trim: true,
    maxlength: [500, 'Description cannot exceed 500 characters'],
  },
  longDescription: {
    type: String,
    trim: true,
    maxlength: [2000, 'Long description cannot exceed 2000 characters'],
  },
  translations: {
    type: Map,
    of: DestinationTranslationSchema,
  },
  
  coordinates: {
    type: CoordinatesSchema,
    required: false,
  },
  
currency: {
  type: String,
  uppercase: true,
  trim: true,
  required: false,
  // No validation - completely optional
},
 timezone: {
  type: String,
  trim: true,
  validate: {
    validator: function(v: string) {
      // Only validate if timezone is provided and not empty
      return !v || v.length > 0; // Allow empty or any non-empty string
    },
    message: 'Timezone must not be empty when provided'
  }
},
  bestTimeToVisit: {
    type: String,
    trim: true,
    maxlength: [200, 'Best time to visit cannot exceed 200 characters'],
  },
  gettingThere: {
    type: String,
    trim: true,
    maxlength: [500, 'Getting there guidance cannot exceed 500 characters'],
  },
  gettingAround: {
    type: String,
    trim: true,
    maxlength: [500, 'Getting around guidance cannot exceed 500 characters'],
  },
  
  // Content Arrays
  highlights: {
    type: [String],
    default: [],
    validate: {
      validator: function(arr: string[]) {
        return arr.every(item => item.trim().length > 0 && item.length <= 200);
      },
      message: 'Each highlight must be non-empty and not exceed 200 characters'
    }
  },
  thingsToDo: {
    type: [String],
    default: [],
    validate: {
      validator: function(arr: string[]) {
        return arr.every(item => item.trim().length > 0 && item.length <= 300);
      },
      message: 'Each thing to do must be non-empty and not exceed 300 characters'
    }
  },
  localCustoms: {
    type: [String],
    default: [],
    validate: {
      validator: function(arr: string[]) {
        return arr.every(item => item.trim().length > 0 && item.length <= 500);
      },
      message: 'Each custom must be non-empty and not exceed 500 characters'
    }
  },
  
  // Travel Information
  visaRequirements: {
    type: String,
    trim: true,
    maxlength: [1000, 'Visa requirements cannot exceed 1000 characters'],
  },
  languagesSpoken: {
    type: [String],
    default: [],
    validate: {
      validator: function(arr: string[]) {
        return arr.every(lang => lang.trim().length > 0 && lang.length <= 50);
      },
      message: 'Each language must be non-empty and not exceed 50 characters'
    }
  },
  emergencyNumber: {
    type: String,
    trim: true,
    validate: {
      validator: function(v: string) {
        return !v || /^[\d\s\-\+\(\)]+$/.test(v);
      },
      message: 'Emergency number must contain only numbers, spaces, and phone characters'
    }
  },
  
  // Climate & Weather
  averageTemperature: {
    type: AverageTemperatureSchema,
  },
  climate: {
    type: String,
    trim: true,
    maxlength: [500, 'Climate description cannot exceed 500 characters'],
  },
  weatherWarnings: {
    type: [String],
    default: [],
    validate: {
      validator: function(arr: string[]) {
        return arr.every(warning => warning.trim().length > 0 && warning.length <= 300);
      },
      message: 'Each weather warning must be non-empty and not exceed 300 characters'
    }
  },
  faqs: {
    type: [FaqSchema],
    default: [],
  },
  travelTips: {
    type: [TravelTipSchema],
    default: [],
  },
  bestDealTourIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tour',
  }],
  topTourIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tour',
  }],
  
  // Status & Meta
  featured: {
    type: Boolean,
    default: false,
    index: true,
  },
  isPublished: {
    type: Boolean,
    default: true,
    index: true,
  },
  // Recoverable deletion. Archived destinations are unpublished and retained
  // with their tour relationships intact until an administrator restores them.
  archivedAt: { type: Date, default: null, index: true },
  // Staff names and mail addresses. Whole records reach public pages, so these
  // stay out of every read; a staff screen that shows them selects them by name.
  archivedBy: { type: String, trim: true, maxlength: 255, default: null, select: false },
  createdBy: { type: AuditActorSchema, default: undefined, select: false },
  updatedBy: { type: AuditActorSchema, default: undefined, select: false },
  tourCount: {
    type: Number,
    default: 0,
    min: [0, 'Tour count cannot be negative'],
    index: true,
  },
  
  // SEO & Meta
  metaTitle: {
    type: String,
    trim: true,
    maxlength: [60, 'Meta title cannot exceed 60 characters'],
  },
metaDescription: {
    type: String,
    trim: true,
    maxlength: [160, 'Meta description cannot exceed 160 characters'],
  },
  keywords: [{ type: String, trim: true }],
  tags: {
    type: [String],
    default: [],
    validate: {
      validator: function(arr: string[]) {
        return arr.every(tag => tag.trim().length > 0 && tag.length <= 50);
      },
      message: 'Each tag must be non-empty and not exceed 50 characters'
    }
  },
}, {
  timestamps: true,
  // Production receiver indexes are installed only by the reviewed migration.
  // Keep model initialization read-only until that separately approved step.
  autoIndex: process.env.NODE_ENV !== 'production',
  autoCreate: process.env.NODE_ENV !== 'production',
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

// Indexes for performance
// Slug and name are unique per tenant (legacy default-site docs all index
// tenantId as null). Ops note: the old single-field unique indexes `slug_1`
// and `name_1` must be dropped in prod before two tenants can share a
// slug/name (same migration as the blogs `slug_1` index).
DestinationSchema.index({ slug: 1, tenantId: 1 }, { unique: true });
DestinationSchema.index({ name: 1, tenantId: 1 }, { unique: true });
DestinationSchema.index({ contentEnginePublishReceiptId: 1 }, { unique: true, sparse: true });
DestinationSchema.index({ name: 'text', description: 'text', country: 'text' });
DestinationSchema.index({ featured: 1, isPublished: 1 });
DestinationSchema.index({ archivedAt: 1, name: 1 });
DestinationSchema.index({ country: 1, featured: 1 });
DestinationSchema.index({ tourCount: -1 });

// Virtual for full name with country
DestinationSchema.virtual('fullName').get(function() {
  return this.country ? `${this.name}, ${this.country}` : this.name;
});

// Virtual for coordinate string
DestinationSchema.virtual('coordinateString').get(function() {
  if (this.coordinates && this.coordinates.lat && this.coordinates.lng) {
    return `${this.coordinates.lat}, ${this.coordinates.lng}`;
  }
  return 'Not specified';
});

// Pre-save middleware to ensure slug is generated
DestinationSchema.pre('save', function() {
  // Auto-generate slug from name if not provided
  if (this.isModified('name') && !this.isModified('slug')) {
    this.slug = this.name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .trim();
  }
  
});

// Post-save hook to sync to Algolia.
// Default-site content only — see the matching guard on Blog: an unstamped hit
// is read as default-site content by the search UIs.
DestinationSchema.post('save', async function(doc) {
  try {
    if (doc.isPublished && isDefaultTenant(doc.tenantId)) {
      const { syncDestinationToAlgolia } = await import('../algolia');
      await syncDestinationToAlgolia(doc);
      console.log(`Auto-synced destination ${doc._id} to Algolia`);
    }
  } catch (error) {
    console.error('Error auto-syncing destination to Algolia:', error);
  }
});

// Post-delete hooks to remove from Algolia
DestinationSchema.post('findOneAndDelete', async function(doc) {
  try {
    if (doc) {
      const { deleteDestinationFromAlgolia } = await import('../algolia');
      await deleteDestinationFromAlgolia(doc._id.toString());
      console.log(`Auto-deleted destination ${doc._id} from Algolia`);
    }
  } catch (error) {
    console.error('Error auto-deleting destination from Algolia:', error);
  }
});

DestinationSchema.post('deleteOne', async function(doc) {
  try {
    if (doc) {
      const { deleteDestinationFromAlgolia } = await import('../algolia');
      await deleteDestinationFromAlgolia(doc._id.toString());
      console.log(`Auto-deleted destination ${doc._id} from Algolia`);
    }
  } catch (error) {
    console.error('Error auto-deleting destination from Algolia:', error);
  }
});

export default models.Destination || mongoose.model<IDestination>('Destination', DestinationSchema);
