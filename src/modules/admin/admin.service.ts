import mongoose from 'mongoose';
import { AppError } from '../../shared/AppError.js';
import { buildMeta, parsePagination } from '../../shared/pagination.js';
import { Listing } from '../listing/listing.model.js';
import {
  adminRemoveListing,
  adminSetFeatured,
  adminSetListingStatus,
} from '../listing/listing.service.js';
import { Order } from '../order/order.model.js';
import { Payment } from '../payment/payment.model.js';
import { refundOrder } from '../payment/payment.service.js';
import { Review } from '../review/review.model.js';
import { deleteReview } from '../review/review.service.js';
import { SellerApplication } from '../sellerApplication/sellerApplication.model.js';
import { deleteApplication, reviewApplication } from '../sellerApplication/sellerApplication.service.js';
import { User, type UserRole } from '../user/user.model.js';

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function listUsers(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query);
  const filter: Record<string, unknown> = {};
  if (typeof query.role === 'string') filter.role = query.role;
  if (typeof query.search === 'string' && query.search) {
    const rx = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: rx }, { email: rx }];
  }
  const [data, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);
  return { data, meta: buildMeta(total, { page, limit, skip }) };
}

export async function setUserBanned(id: string, isBanned: boolean, adminId: string) {
  if (id === adminId) throw AppError.badRequest('You cannot ban yourself');
  const user = await User.findByIdAndUpdate(
    id,
    { $set: { isBanned } },
    { returnDocument: 'after' },
  );
  if (!user) throw AppError.notFound('User not found');
  return user;
}

export async function setUserRole(id: string, role: UserRole, adminId: string) {
  if (id === adminId) throw AppError.badRequest('You cannot change your own role');
  const update: Record<string, unknown> = { role };
  if (role === 'seller') update.sellerStatus = 'approved';
  if (role === 'user') update.sellerStatus = 'none';
  const user = await User.findByIdAndUpdate(id, { $set: update }, { returnDocument: 'after' });
  if (!user) throw AppError.notFound('User not found');
  return user;
}

export async function listSellerApplications(status?: string) {
  const filter: Record<string, unknown> = { deletedAt: { $exists: false } };
  if (status) filter.status = status;
  return SellerApplication.find(filter).sort({ createdAt: -1 }).limit(200);
}

export { reviewApplication, deleteApplication };

export async function listListings(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query);
  const filter: Record<string, unknown> = { isDeleted: false };
  if (typeof query.status === 'string') filter.status = query.status;
  if (typeof query.search === 'string' && query.search) {
    filter.title = new RegExp(escapeRegex(query.search), 'i');
  }
  const [data, total] = await Promise.all([
    Listing.find(filter)
      .populate('sellerId', 'name email businessName')
      .populate('categoryId', 'name')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Listing.countDocuments(filter),
  ]);
  return { data, meta: buildMeta(total, { page, limit, skip }) };
}

export { adminSetListingStatus, adminSetFeatured, adminRemoveListing };

export async function listOrders(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query);
  const filter: Record<string, unknown> = {};
  if (typeof query.status === 'string') filter.status = query.status;
  if (typeof query.paymentStatus === 'string') filter.paymentStatus = query.paymentStatus;
  const [data, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Order.countDocuments(filter),
  ]);
  return { data, meta: buildMeta(total, { page, limit, skip }) };
}

export async function getOrder(id: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) throw AppError.notFound('Order not found');
  const order = await Order.findById(id);
  if (!order) throw AppError.notFound('Order not found');
  return order;
}

export { refundOrder };

export async function listTransactions(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query);
  const filter: Record<string, unknown> = {};
  if (typeof query.status === 'string') filter.status = query.status;
  const [data, total] = await Promise.all([
    Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Payment.countDocuments(filter),
  ]);
  return { data, meta: buildMeta(total, { page, limit, skip }) };
}

export async function listReviews(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query);
  const filter: Record<string, unknown> = {};
  if (typeof query.sellerId === 'string') filter.sellerId = query.sellerId;
  const [data, total] = await Promise.all([
    Review.find(filter)
      .populate('reviewerId', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Review.countDocuments(filter),
  ]);
  return { data, meta: buildMeta(total, { page, limit, skip }) };
}

export { deleteReview };
