import mongoose, { Schema, type HydratedDocument, type Model } from 'mongoose';

export type ListingCondition = 'new' | 'like-new' | 'used' | 'refurbished';
export type ListingStatus = 'pending' | 'active' | 'rejected' | 'sold';

export interface IListing {
  title: string;
  description: string;
  images: string[];
  price: number;
  categoryId: mongoose.Types.ObjectId;
  condition: ListingCondition;
  location: string;
  sellerId: string;
  status: ListingStatus;
  isFeatured: boolean;
  views: number;
  reservedUntil?: Date;
  reservedBy?: string;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type ListingDocument = HydratedDocument<IListing>;

const listingSchema = new Schema<IListing>(
  {
    title: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
    images: [{ type: String, maxlength: 500 }],
    price: { type: Number, required: true, min: 0 },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
    condition: {
      type: String,
      required: true,
      enum: ['new', 'like-new', 'used', 'refurbished'],
      index: true,
    },
    location: { type: String, required: true, trim: true, maxlength: 100, index: true },
    sellerId: { type: String, required: true, ref: 'User', index: true },
    status: {
      type: String,
      enum: ['pending', 'active', 'rejected', 'sold'],
      default: 'pending',
      index: true,
    },
    isFeatured: { type: Boolean, default: false, index: true },
    views: { type: Number, default: 0 },
    reservedUntil: { type: Date },
    reservedBy: { type: String, ref: 'User' },
    isDeleted: { type: Boolean, default: false, index: true },
  },
  { timestamps: true, collection: 'listings' },
);

listingSchema.index({ status: 1, isDeleted: 1, createdAt: -1 });
listingSchema.index({ status: 1, isDeleted: 1, price: 1 });
listingSchema.index({ status: 1, isFeatured: 1, views: -1 });
listingSchema.index({ title: 'text', description: 'text' });

export const Listing: Model<IListing> =
  (mongoose.models.Listing as Model<IListing> | undefined) ??
  mongoose.model<IListing>('Listing', listingSchema);
