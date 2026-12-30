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

/**
 * Bangladesh-time (UTC+6, no DST) createdAt bounds from date filters.
 * Date-only values (YYYY-MM-DD) cover the whole local day; full ISO
 * datetimes are treated as instants. Returns a Mongo range object or undefined.
 */
function bdDayBounds(fromRaw: unknown, toRaw: unknown): Record<string, Date> | undefined {
  const BD_OFFSET_MS = 6 * 60 * 60 * 1000;
  const startOfLocalDay = (value: unknown): Date | null => {
    if (typeof value !== 'string') return null;
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) return new Date(Date.UTC(Number(match[1] ?? 0), Number(match[2] ?? 1) - 1, Number(match[3] ?? 1)) - BD_OFFSET_MS);
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };
  const from = startOfLocalDay(fromRaw);
  const to = startOfLocalDay(toRaw);
  const bounds: Record<string, Date> = {};
  if (from) bounds.$gte = from;
  if (to) {
    const isDateOnly = typeof toRaw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(toRaw);
    if (isDateOnly) bounds.$lt = new Date(to.getTime() + 24 * 60 * 60 * 1000);
    else bounds.$lte = to;
  }
  return Object.keys(bounds).length ? bounds : undefined;
}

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
  if (isBanned) {
    const target = await User.findById(id).select('role');
    if (!target) throw AppError.notFound('User not found');
    if (target.role === 'admin') throw AppError.badRequest('Administrators cannot be banned');
  }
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

export async function getUserDetail(id: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) throw AppError.notFound('User not found');
  const user = await User.findById(id);
  if (!user) throw AppError.notFound('User not found');
  const [purchases, sales] = await Promise.all([
    Order.find({ buyerId: id }).sort({ createdAt: -1 }).limit(20),
    Order.find({ sellerId: id }).sort({ createdAt: -1 }).limit(20),
  ]);
  return { user, purchases, sales };
}

/**
 * Legacy/seeded seller accounts may have no SellerApplication (they were
 * created directly in the users collection). Backfill a missing application
 * on read so every seller shows up — and is actionable — on this page.
 */
async function backfillMissingApplications(): Promise<void> {
  const sellerUsers = await User.find({
    $or: [{ role: 'seller' }, { sellerStatus: { $in: ['pending', 'approved', 'rejected'] } }],
  }).select('_id name businessName businessDescription sellerStatus');
  for (const u of sellerUsers) {
    const status =
      u.sellerStatus === 'approved' || u.sellerStatus === 'rejected' ? u.sellerStatus : 'pending';
    await SellerApplication.updateOne(
      { userId: String(u._id), deletedAt: { $exists: false } },
      {
        $setOnInsert: {
          userId: String(u._id),
          businessName: u.businessName ?? u.name,
          ...(u.businessDescription ? { businessDescription: u.businessDescription } : {}),
          status,
          source: 'register',
        },
      },
      { upsert: true },
    );
  }
}

export async function listSellerApplications(status?: string, search?: string) {
  await backfillMissingApplications();
  const filter: Record<string, unknown> = { deletedAt: { $exists: false } };
  if (status) filter.status = status;
  const q = search?.trim();
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    const matchedUsers = await User.find({ $or: [{ name: rx }, { email: rx }] }).select('_id');
    filter.$or = [
      { businessName: rx },
      { userId: { $in: matchedUsers.map((u) => String(u._id)) } },
    ];
  }
  return SellerApplication.find(filter).sort({ createdAt: -1 }).limit(200);
}

export { reviewApplication, deleteApplication };

export async function listListings(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query);
  const filter: Record<string, unknown> = { isDeleted: false };
  if (typeof query.sellerId === 'string' && query.sellerId) {
    if (!mongoose.Types.ObjectId.isValid(query.sellerId)) {
      return { data: [], meta: buildMeta(0, { page, limit, skip }) };
    }
    filter.sellerId = query.sellerId;
  }
  if (typeof query.status === 'string') filter.status = query.status;
  if (typeof query.search === 'string' && query.search) {
    filter.title = new RegExp(escapeRegex(query.search), 'i');
  }
  const sortMap: Record<string, Record<string, 1 | -1>> = {
    newest: { createdAt: -1 },
    price_asc: { price: 1, createdAt: -1 },
    price_desc: { price: -1, createdAt: -1 },
    views: { views: -1, createdAt: -1 },
  };
  const sort = typeof query.sort === 'string' && query.sort in sortMap ? sortMap[query.sort] : sortMap.newest;
  const [data, total] = await Promise.all([
    Listing.find(filter)
      .populate('sellerId', 'name email businessName')
      .populate('categoryId', 'name')
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Listing.countDocuments(filter),
  ]);
  return { data, meta: buildMeta(total, { page, limit, skip }) };
}

export { adminSetListingStatus, adminSetFeatured, adminRemoveListing };

export async function listOrders(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query);
  const match: Record<string, unknown> = {};
  if (typeof query.status === 'string') match.status = query.status;
  if (typeof query.paymentStatus === 'string') match.paymentStatus = query.paymentStatus;
  const bounds = bdDayBounds(query.dateFrom, query.dateTo);
  if (bounds) match.createdAt = bounds;

  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    const matchedUsers = await User.find({ $or: [{ name: rx }, { email: rx }] }).select('_id');
    const userIds = matchedUsers.map((u) => String(u._id));
    match.$and = [
      {
        $or: [
          { 'listingSnapshot.title': rx },
          { buyerId: { $in: userIds } },
          { sellerId: { $in: userIds } },
          // ObjectId substring match (incl. the short "#BD-XXXXXX" suffix)
          { $expr: { $regexMatch: { input: { $toString: '$_id' }, regex: escapeRegex(search), options: 'i' } } },
        ],
      },
    ];
  }

  const [data, total] = await Promise.all([
    Order.find(match)
      .populate('buyerId', 'name email profileImage businessName')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Order.countDocuments(match),
  ]);
  return { data, meta: buildMeta(total, { page, limit, skip }) };
}

export async function getOrder(id: string) {
  if (!mongoose.Types.ObjectId.isValid(id)) throw AppError.notFound('Order not found');
  const order = await Order.findById(id)
    .populate('buyerId', 'name email profileImage businessName')
    .populate('sellerId', 'name email profileImage businessName');
  if (!order) throw AppError.notFound('Order not found');
  const payment = await Payment.findOne({ orderId: order._id }).sort({ createdAt: -1 });
  return { ...order.toJSON(), payment: payment ?? null };
}

export { refundOrder };

export async function listTransactions(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query);
  const match: Record<string, unknown> = {};
  if (typeof query.status === 'string') match.status = query.status;
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search) {
    match.$and = [
      {
        $or: [
          { transactionId: new RegExp(escapeRegex(search), 'i') },
          { $expr: { $regexMatch: { input: { $toString: '$orderId' }, regex: escapeRegex(search), options: 'i' } } },
        ],
      },
    ];
  }
  const [result] = await Payment.aggregate([
    { $match: match },
    { $sort: { createdAt: -1 } },
    { $facet: { data: [{ $skip: skip }, { $limit: limit }], total: [{ $count: 'count' }] } },
  ]);
  const data = result?.data ?? [];
  const total = result?.total?.[0]?.count ?? 0;
  return { data, meta: buildMeta(total, { page, limit, skip }) };
}

export async function listReviews(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query);
  const filter: Record<string, unknown> = {};
  if (typeof query.sellerId === 'string') filter.sellerId = query.sellerId;
  const rating = Number(query.rating);
  if (Number.isInteger(rating) && rating >= 1 && rating <= 5) filter.rating = rating;
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    const matchedUsers = await User.find({ $or: [{ name: rx }, { email: rx }] }).select('_id');
    filter.$and = [
      {
        $or: [
          { comment: rx },
          { reviewerId: { $in: matchedUsers.map((u) => String(u._id)) } },
          { sellerId: rx },
        ],
      },
    ];
  }
  const [data, total] = await Promise.all([
    Review.find(filter)
      .populate('reviewerId', 'name email')
      .populate('sellerId', 'name email businessName')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Review.countDocuments(filter),
  ]);
  return { data, meta: buildMeta(total, { page, limit, skip }) };
}

export { deleteReview };
