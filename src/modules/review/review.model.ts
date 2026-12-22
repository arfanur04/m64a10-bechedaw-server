import mongoose, { Schema, type HydratedDocument, type Model } from 'mongoose';

export interface IReview {
  orderId: mongoose.Types.ObjectId;
  reviewerId: string;
  sellerId: string;
  listingId: mongoose.Types.ObjectId;
  rating: number;
  comment?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type ReviewDocument = HydratedDocument<IReview>;

const reviewSchema = new Schema<IReview>(
  {
    orderId: {
      type: Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      unique: true,
    },
    reviewerId: { type: String, required: true, ref: 'User', index: true },
    sellerId: { type: String, required: true, ref: 'User', index: true },
    listingId: { type: Schema.Types.ObjectId, ref: 'Listing', required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, maxlength: 1000 },
  },
  { timestamps: true, collection: 'reviews' },
);

reviewSchema.index({ sellerId: 1, createdAt: -1 });

export const Review: Model<IReview> =
  (mongoose.models.Review as Model<IReview> | undefined) ??
  mongoose.model<IReview>('Review', reviewSchema);
