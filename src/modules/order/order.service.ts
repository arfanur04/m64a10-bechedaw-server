import mongoose from 'mongoose';
import { AppError } from '../../shared/AppError.js';
import { buildMeta, parsePagination, type PaginationMeta } from '../../shared/pagination.js';
import { Listing, type ListingDocument } from '../listing/listing.model.js';
import { createNotification } from '../notification/notification.service.js';
import { User } from '../user/user.model.js';
import { Order, type IOrder, type OrderDocument, type OrderStatus } from './order.model.js';
import type { CreateOrderInput } from './order.validation.js';

/** Reservation window — matches the 30-minute Stripe Checkout session expiry. */
export const RESERVATION_MINUTES = 30;

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['shipped', 'cancelled', 'refunded'],
  shipped: ['delivered', 'refunded'],
  delivered: ['refunded'],
  cancelled: [],
  refunded: [],
};

export function assertTransition(order: IOrder, to: OrderStatus): void {
  if (!ALLOWED_TRANSITIONS[order.status].includes(to)) {
    throw AppError.badRequest(`Cannot move order from ${order.status} to ${to}`);
  }
}

export function pushHistory(order: OrderDocument, status: OrderStatus, note?: string): void {
  order.status = status;
  order.statusHistory.push({ status, changedAt: new Date(), ...(note ? { note } : {}) });
}

function snapshotOf(listing: ListingDocument): Record<string, unknown> {
  return {
    listingId: listing.id,
    title: listing.title,
    price: listing.price,
    image: listing.images[0] ?? null,
    condition: listing.condition,
    location: listing.location,
    categoryId: String(listing.categoryId),
  };
}

/**
 * Create a pending order and atomically reserve the listing so two buyers
 * cannot buy it. Used directly by `POST /orders` and by Stripe checkout.
 * The price is always read from the database — never from the client.
 */
export async function createOrderWithReservation(
  buyerId: string,
  input: CreateOrderInput,
): Promise<OrderDocument> {
  // Admins manage the platform; they must not buy. Checked here (DB role,
  // not the token) so direct orders and Stripe checkout are both covered.
  const buyer = await User.findById(buyerId).select('role').lean();
  if (!buyer) throw AppError.notFound('User not found');
  if (buyer.role === 'admin') throw AppError.forbidden('Admins cannot place orders');

  const listing = await Listing.findById(input.listingId);
  if (!listing || listing.isDeleted || listing.status !== 'active') {
    throw AppError.notFound('Listing not found or not available');
  }
  if (listing.sellerId === buyerId) {
    throw AppError.badRequest('You cannot buy your own listing');
  }

  const reservedUntil = new Date(Date.now() + RESERVATION_MINUTES * 60 * 1000);
  const session = await mongoose.startSession();
  try {
    let created: OrderDocument | null = null;
    await session.withTransaction(async () => {
      const now = new Date();
      const reserved = await Listing.findOneAndUpdate(
        {
          _id: listing._id,
          status: 'active',
          isDeleted: false,
          $or: [
            { reservedUntil: { $exists: false } },
            { reservedUntil: null },
            { reservedUntil: { $lte: now } },
          ],
        },
        { $set: { reservedUntil, reservedBy: buyerId } },
        { returnDocument: 'after', session },
      );
      if (!reserved) throw AppError.conflict('Listing is already reserved or sold');

      const [order] = await Order.create(
        [
          {
            buyerId,
            sellerId: reserved.sellerId,
            listingId: reserved._id,
            listingSnapshot: snapshotOf(reserved),
            amount: reserved.price,
            status: 'pending',
            paymentStatus: 'unpaid',
            shippingAddress: input.shippingAddress,
            refundRequested: false,
            statusHistory: [{ status: 'pending', changedAt: new Date() }],
          },
        ],
        { session },
      );
      created = order as OrderDocument;
    });
    if (!created) throw AppError.conflict('Could not create order');
    return created;
  } finally {
    await session.endSession();
  }
}

/** Release a reservation (only if still held by this buyer). */
export async function releaseReservation(
  listingId: mongoose.Types.ObjectId | string,
  buyerId: string,
  session?: mongoose.ClientSession,
): Promise<void> {
  await Listing.updateOne(
    { _id: listingId, reservedBy: buyerId },
    { $unset: { reservedUntil: '', reservedBy: '' } },
    session ? { session } : undefined,
  );
}

export async function getOrderForUser(
  id: string,
  userId: string,
  isAdmin = false,
): Promise<OrderDocument> {
  if (!mongoose.Types.ObjectId.isValid(id)) throw AppError.notFound('Order not found');
  const order = await Order.findById(id);
  if (!order) throw AppError.notFound('Order not found');
  if (!isAdmin && order.buyerId !== userId && order.sellerId !== userId) {
    throw AppError.forbidden('You do not have access to this order');
  }
  return order;
}

export async function listOrdersForUser(
  userId: string,
  scope: 'buyer' | 'seller',
  query: Record<string, unknown>,
): Promise<{ data: OrderDocument[]; meta: PaginationMeta }> {
  const { page, limit, skip } = parsePagination(query);
  const filter: Record<string, unknown> =
    scope === 'seller' ? { sellerId: userId } : { buyerId: userId };
  if (typeof query.status === 'string') filter.status = query.status;
  const ordersQuery = Order.find(filter);
  if (scope === 'seller') ordersQuery.populate('buyerId', 'name email');
  const [data, total] = await Promise.all([
    ordersQuery.sort({ createdAt: -1 }).skip(skip).limit(limit),
    Order.countDocuments(filter),
  ]);
  return { data, meta: buildMeta(total, { page, limit, skip }) };
}

export async function cancelOrder(
  id: string,
  userId: string,
  isAdmin = false,
): Promise<OrderDocument> {
  const order = await getOrderForUser(id, userId, isAdmin);
  if (order.paymentStatus === 'paid') {
    throw AppError.badRequest('Paid orders must go through the refund process');
  }
  assertTransition(order, 'cancelled');
  pushHistory(order, 'cancelled', 'Cancelled');
  await order.save();
  await releaseReservation(order.listingId, order.buyerId);
  const otherParty = order.buyerId === userId ? order.sellerId : order.buyerId;
  await createNotification({
    userId: otherParty,
    type: 'order_status',
    message: 'An order was cancelled.',
    link: `/orders/${order.id}`,
  });
  return order;
}

export async function shipOrder(id: string, sellerId: string): Promise<OrderDocument> {
  const order = await getOrderForUser(id, sellerId);
  if (order.sellerId !== sellerId) throw AppError.forbidden('Only the seller can ship this order');
  assertTransition(order, 'shipped');
  pushHistory(order, 'shipped', 'Shipped by seller');
  await order.save();
  await createNotification({
    userId: order.buyerId,
    type: 'order_status',
    message: 'Your order has shipped.',
    link: `/orders/${order.id}`,
  });
  return order;
}

export async function deliverOrder(id: string, buyerId: string): Promise<OrderDocument> {
  const order = await getOrderForUser(id, buyerId);
  if (order.buyerId !== buyerId) throw AppError.forbidden('Only the buyer can confirm delivery');
  assertTransition(order, 'delivered'); // only reachable from `shipped`
  pushHistory(order, 'delivered', 'Delivered confirmed by buyer');
  await order.save();
  return order;
}

export async function requestRefund(
  id: string,
  buyerId: string,
  reason?: string,
): Promise<OrderDocument> {
  const order = await getOrderForUser(id, buyerId);
  if (order.buyerId !== buyerId) throw AppError.forbidden('Only the buyer can request a refund');
  if (order.paymentStatus !== 'paid') {
    throw AppError.badRequest('Only paid orders can request a refund');
  }
  if (order.status === 'cancelled' || order.status === 'refunded') {
    throw AppError.badRequest(`Order is already ${order.status}`);
  }
  order.refundRequested = true;
  if (reason) order.refundReason = reason;
  await order.save();
  await createNotification({
    userId: order.sellerId,
    type: 'refund',
    message: 'The buyer requested a refund for an order.',
    link: `/orders/${order.id}`,
  });
  return order;
}

/** Receipt data for the buyer/seller/admin of an order. */
export async function getReceipt(id: string, userId: string, isAdmin = false) {
  const order = await getOrderForUser(id, userId, isAdmin);
  const PaymentModel = mongoose.models.Payment as
    mongoose.Model<Record<string, unknown>> | undefined;
  let payment: Record<string, unknown> | null = null;
  if (PaymentModel) {
    payment = (await PaymentModel.findOne({ orderId: order._id }).lean()) ?? null;
  }
  return {
    orderId: order.id,
    buyerId: order.buyerId,
    sellerId: order.sellerId,
    listing: order.listingSnapshot,
    amount: order.amount,
    status: order.status,
    paymentStatus: order.paymentStatus,
    shippingAddress: order.shippingAddress,
    refundRequested: order.refundRequested,
    createdAt: order.createdAt,
    transactionId: payment?.transactionId ?? null,
    paymentMethod: payment?.method ?? null,
  };
}
