import mongoose, { Schema, type HydratedDocument, type Model } from 'mongoose';

export type ApplicationStatus = 'pending' | 'approved' | 'rejected';

export interface ISellerApplication {
  userId: string;
  businessName: string;
  businessDescription?: string;
  /** Private NID document reference (Cloudinary public_id / secure URL) — admins only. */
  nidOrDocument?: string;
  nidPublicId?: string;
  status: ApplicationStatus;
  reviewedBy?: string;
  reviewedAt?: Date;
  /** Soft delete (admin): record is kept, excluded from all lists. */
  deletedAt?: Date;
  deletedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type SellerApplicationDocument = HydratedDocument<ISellerApplication>;

const sellerApplicationSchema = new Schema<ISellerApplication>(
  {
    userId: { type: String, required: true, ref: 'User', index: true },
    businessName: { type: String, required: true, trim: true, maxlength: 150 },
    businessDescription: { type: String, trim: true, maxlength: 1000 },
    nidOrDocument: { type: String },
    nidPublicId: { type: String },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    reviewedBy: { type: String, ref: 'User' },
    reviewedAt: { type: Date },
    deletedAt: { type: Date },
    deletedBy: { type: String, ref: 'User' },
  },
  { timestamps: true, collection: 'sellerApplications' },
);

sellerApplicationSchema.index({ userId: 1, status: 1 });

export const SellerApplication: Model<ISellerApplication> =
  (mongoose.models.SellerApplication as Model<ISellerApplication> | undefined) ??
  mongoose.model<ISellerApplication>('SellerApplication', sellerApplicationSchema);
