import mongoose, { Schema, type HydratedDocument, type Model } from 'mongoose';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'refunded';
export type PaymentStatus = 'unpaid' | 'paid' | 'failed' | 'refunded';

export interface IStatusHistoryEntry {
  status: OrderStatus;
  changedAt: Date;
  note?: string;
}

export interface IOrder {
  buyerId: string;
  sellerId: string;
  listingId: mongoose.Types.ObjectId;
  listingSnapshot: Record<string, unknown>;
  amount: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  shippingAddress: unknown;
  refundRequested: boolean;
  refundReason?: string;
  statusHistory: IStatusHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

export type OrderDocument = HydratedDocument<IOrder>;

const statusHistorySchema = new Schema<IStatusHistoryEntry>(
  {
    status: { type: String, required: true },
    changedAt: { type: Date, default: () => new Date() },
    note: { type: String },
  },
  { _id: false },
);

const orderSchema = new Schema<IOrder>(
  {
    buyerId: { type: String, required: true, ref: 'User', index: true },
    sellerId: { type: String, required: true, ref: 'User', index: true },
    listingId: { type: Schema.Types.ObjectId, ref: 'Listing', required: true, index: true },
    listingSnapshot: { type: Schema.Types.Mixed, required: true },
    amount: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled', 'refunded'],
      default: 'pending',
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ['unpaid', 'paid', 'failed', 'refunded'],
      default: 'unpaid',
      index: true,
    },
    shippingAddress: { type: Schema.Types.Mixed, required: true },
    refundRequested: { type: Boolean, default: false },
    refundReason: { type: String, trim: true, maxlength: 500 },
    statusHistory: { type: [statusHistorySchema], default: [] },
  },
  { timestamps: true, collection: 'orders' },
);

orderSchema.index({ buyerId: 1, createdAt: -1 });
orderSchema.index({ sellerId: 1, createdAt: -1 });
orderSchema.index({ listingId: 1, status: 1 });

export const Order: Model<IOrder> =
  (mongoose.models.Order as Model<IOrder> | undefined) ??
  mongoose.model<IOrder>('Order', orderSchema);
