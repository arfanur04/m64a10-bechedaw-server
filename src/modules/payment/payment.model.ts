import mongoose, { Schema, type HydratedDocument, type Model } from 'mongoose';

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';

export interface IPayment {
  orderId: mongoose.Types.ObjectId;
  transactionId: string;
  stripeSessionId: string;
  stripePaymentIntentId?: string;
  amount: number;
  method: string;
  status: PaymentStatus;
  gatewayResponse?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export type PaymentDocument = HydratedDocument<IPayment>;

const paymentSchema = new Schema<IPayment>(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    transactionId: { type: String, required: true, unique: true },
    stripeSessionId: { type: String, required: true, unique: true },
    stripePaymentIntentId: { type: String },
    amount: { type: Number, required: true, min: 0 },
    method: { type: String, default: 'stripe', trim: true },
    status: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'refunded'],
      default: 'pending',
      index: true,
    },
    gatewayResponse: { type: Schema.Types.Mixed },
  },
  { timestamps: true, collection: 'payments' },
);

paymentSchema.index({ orderId: 1, status: 1 });

export const Payment: Model<IPayment> =
  (mongoose.models.Payment as Model<IPayment> | undefined) ??
  mongoose.model<IPayment>('Payment', paymentSchema);
