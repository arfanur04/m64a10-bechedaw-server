import mongoose from 'mongoose';
import { AppError } from '../../shared/AppError.js';
import {
  Notification,
  type NotificationDocument,
  type NotificationType,
} from './notification.model.js';
import { User } from '../user/user.model.js';

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  message: string;
  link?: string;
}

/** Internal helper used by other services. Pass a session to join a transaction. */
export async function createNotification(
  input: CreateNotificationInput,
  session?: mongoose.ClientSession,
): Promise<NotificationDocument> {
  const [doc] = await Notification.create(
    [{ ...input, isRead: false }],
    session ? { session } : undefined,
  );
  return doc as NotificationDocument;
}

/** Notify every admin (e.g. a new seller application awaiting review). */
export async function notifyAdmins(
  input: Omit<CreateNotificationInput, 'userId'>,
): Promise<void> {
  const admins = await User.find({ role: 'admin' }).select('_id').lean();
  await Promise.all(admins.map((admin) => createNotification({ ...input, userId: String(admin._id) })));
}

export async function listForUser(
  userId: string,
  unreadOnly = false,
): Promise<NotificationDocument[]> {
  const filter: Record<string, unknown> = { userId };
  if (unreadOnly) filter.isRead = false;
  return Notification.find(filter).sort({ createdAt: -1 }).limit(100);
}

export async function markRead(id: string, userId: string): Promise<NotificationDocument> {
  const doc = await Notification.findOneAndUpdate(
    { _id: id, userId },
    { $set: { isRead: true } },
    { returnDocument: 'after' },
  );
  if (!doc) throw AppError.notFound('Notification not found');
  return doc;
}

export async function markAllRead(userId: string): Promise<number> {
  const res = await Notification.updateMany({ userId, isRead: false }, { $set: { isRead: true } });
  return res.modifiedCount;
}

export async function unreadCount(userId: string): Promise<number> {
  return Notification.countDocuments({ userId, isRead: false });
}
