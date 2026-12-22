import mongoose, { Schema, type HydratedDocument, type Model } from 'mongoose';

export type NotificationType =
  | 'listing_decision'
  | 'application_decision'
  | 'new_order'
  | 'payment_success'
  | 'order_status'
  | 'refund'
  | 'review'
  | 'system';

export interface INotification {
  userId: string;
  type: NotificationType;
  message: string;
  link?: string;
  isRead: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type NotificationDocument = HydratedDocument<INotification>;

const notificationSchema = new Schema<INotification>(
  {
    userId: { type: String, required: true, ref: 'User', index: true },
    type: {
      type: String,
      required: true,
      enum: [
        'listing_decision',
        'application_decision',
        'new_order',
        'payment_success',
        'order_status',
        'refund',
        'review',
        'system',
      ],
      index: true,
    },
    message: { type: String, required: true, trim: true, maxlength: 500 },
    link: { type: String, trim: true },
    isRead: { type: Boolean, default: false, index: true },
  },
  { timestamps: true, collection: 'notifications' },
);

notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });

export const Notification: Model<INotification> =
  (mongoose.models.Notification as Model<INotification> | undefined) ??
  mongoose.model<INotification>('Notification', notificationSchema);
