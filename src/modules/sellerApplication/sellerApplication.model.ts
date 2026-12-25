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
  /** How the application was created: Sell choice at registration vs buyer form. Old records may not have it. */
  source?: 'register' | 'apply';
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
    // No default: legacy records have no source and must be inferred, not assumed 'apply'.
    source: { type: String, enum: ['register', 'apply'] },
    reviewedBy: { type: String, ref: 'User' },
    reviewedAt: { type: Date },
    deletedAt: { type: Date },
    deletedBy: { type: String, ref: 'User' },
  },
  {
    timestamps: true,
    collection: 'sellerApplications',
    // Never serialize raw NID references; expose only whether one exists.
    // Viewing goes through the authorized signed-URL endpoint.
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.hasNidDocument = Boolean(ret.nidOrDocument || ret.nidPublicId);
        delete ret.nidOrDocument;
        delete ret.nidPublicId;
        return ret;
      },
    },
    toObject: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.hasNidDocument = Boolean(ret.nidOrDocument || ret.nidPublicId);
        delete ret.nidOrDocument;
        delete ret.nidPublicId;
        return ret;
      },
    },
  },
);

sellerApplicationSchema.index({ userId: 1, status: 1 });

export const SellerApplication: Model<ISellerApplication> =
  (mongoose.models.SellerApplication as Model<ISellerApplication> | undefined) ??
  mongoose.model<ISellerApplication>('SellerApplication', sellerApplicationSchema);
