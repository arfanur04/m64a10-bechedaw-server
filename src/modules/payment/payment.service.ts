import mongoose from 'mongoose';
import type Stripe from 'stripe';
import { env } from '../../config/env.js';
import { getStripe } from '../../config/stripe.js';
import { AppError } from '../../shared/AppError.js';
import { Listing } from '../listing/listing.model.js';
import { createNotification } from '../notification/notification.service.js';
import {
  createOrderWithReservation,
  pushHistory,
  releaseReservation,
  RESERVATION_MINUTES,
} from '../order/order.service.js';
import { Order, type OrderDocument } from '../order/order.model.js';
import { User } from '../user/user.model.js';
import { Payment, type PaymentDocument } from './payment.model.js';
import type { CheckoutInput } from './payment.validation.js';

export interface CheckoutResult {
  checkoutUrl: string;
  orderId: string;
  sessionId: string;
  expiresAt: Date;
  amount: number;
}

export async function createCheckout(
  buyerId: string,
  input: CheckoutInput,
  serverBaseUrl: string,
): Promise<CheckoutResult> {
  // The buyer's account email is passed as customer_email below: Stripe
  // shows it on the hosted checkout page but does not let it be edited.
  const buyer = await User.findById(buyerId).select('email').lean();
  if (!buyer?.email) throw AppError.notFound('Buyer not found');

  // Reserving first makes two buyers on one listing impossible (409 on race).
  const order = await createOrderWithReservation(buyerId, input);
  const expiresAt = new Date(Date.now() + RESERVATION_MINUTES * 60 * 1000);
  const stripe = getStripe();

  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.create(
      {
        mode: 'payment',
        customer_email: buyer.email,
        line_items: [
          {
            quantity: 1,
            price_data: {
              // DB price only — amount is never taken from the client.
              currency: 'bdt',
              unit_amount: Math.round(order.amount * 100),
              product_data: {
                name: String(
                  (order.listingSnapshot as Record<string, unknown>).title ?? 'Bechedaw listing',
                ),
              },
            },
          },
        ],
        success_url: `${serverBaseUrl}/api/v1/payments/callback?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${env.CLIENT_URL}/payment/cancelled?orderId=${order.id}`,
        expires_at: Math.floor(expiresAt.getTime() / 1000),
        metadata: { orderId: order.id },
        payment_intent_data: { metadata: { orderId: order.id } },
      },
      { idempotencyKey: `bechedaw-checkout-${order.id}` },
    );
  } catch (err) {
    // Roll back the reservation so the listing becomes buyable again.
    pushHistory(order, 'cancelled', 'Checkout session could not be created');
    await order.save().catch(() => undefined);
    await releaseReservation(order.listingId, buyerId).catch(() => undefined);
    throw new AppError(502, 'Payment provider unavailable, please try again', {
      cause: err instanceof Error ? err.message : 'unknown',
    });
  }

  await Payment.create({
    orderId: order._id,
    transactionId: session.id,
    stripeSessionId: session.id,
    amount: order.amount,
    method: 'stripe',
    status: 'pending',
    gatewayResponse: { sessionId: session.id, url: session.url },
  });

  return {
    checkoutUrl: session.url ?? '',
    orderId: order.id,
    sessionId: session.id,
    expiresAt,
    amount: order.amount,
  };
}

export interface FulfillParams {
  orderId: string;
  stripeSessionId: string;
  amountTotal: number | null;
  paymentIntentId?: string | null;
  paymentStatus?: string | null;
}

/**
 * Idempotent fulfillment shared by webhook + callback: verifies amount,
 * then in one transaction marks payment paid, order confirmed, listing sold.
 * Duplicate deliveries are no-ops.
 */
export async function fulfillOrder(
  params: FulfillParams,
): Promise<{ order: OrderDocument; alreadyFulfilled: boolean }> {
  if (params.paymentStatus && params.paymentStatus !== 'paid') {
    throw AppError.badRequest('Payment is not paid');
  }
  const order = await Order.findById(params.orderId);
  if (!order) throw AppError.notFound('Order not found');

  const expectedPaisa = Math.round(order.amount * 100);
  if (params.amountTotal !== null && params.amountTotal !== expectedPaisa) {
    throw AppError.badRequest(
      `Amount mismatch: expected ${expectedPaisa}, got ${params.amountTotal}`,
    );
  }

  const session = await mongoose.startSession();
  try {
    let alreadyFulfilled = false;
    let fulfilledOrder: OrderDocument | null = null;
    await session.withTransaction(async () => {
      const freshOrder = await Order.findById(order._id).session(session);
      const payment = await Payment.findOne({
        $or: [{ stripeSessionId: params.stripeSessionId }, { orderId: order._id }],
      }).session(session);
      if (!freshOrder || !payment) throw AppError.notFound('Order or payment not found');

      if (payment.status === 'paid' && freshOrder.paymentStatus === 'paid') {
        alreadyFulfilled = true;
        fulfilledOrder = freshOrder;
        return;
      }
      if (freshOrder.status === 'cancelled' || freshOrder.status === 'refunded') {
        throw AppError.badRequest(`Order is ${freshOrder.status}, cannot fulfill`);
      }

      payment.status = 'paid';
      if (params.paymentIntentId) {
        payment.stripePaymentIntentId = params.paymentIntentId;
        payment.transactionId = params.paymentIntentId;
      }
      payment.gatewayResponse = {
        sessionId: params.stripeSessionId,
        amountTotal: params.amountTotal,
      };
      await payment.save({ session });

      freshOrder.paymentStatus = 'paid';
      pushHistory(freshOrder, 'confirmed', 'Payment confirmed via Stripe');
      await freshOrder.save({ session });

      await Listing.updateOne(
        { _id: freshOrder.listingId },
        {
          $set: { status: 'sold' },
          $unset: { reservedUntil: '', reservedBy: '' },
        },
        { session },
      );

      await createNotification(
        {
          userId: freshOrder.buyerId,
          type: 'payment_success',
          message: `Payment of BDT ${freshOrder.amount} succeeded for your order.`,
          link: `/orders/${freshOrder.id}`,
        },
        session,
      );
      await createNotification(
        {
          userId: freshOrder.sellerId,
          type: 'new_order',
          message: `You received a new paid order (BDT ${freshOrder.amount}).`,
          link: `/orders/${freshOrder.id}`,
        },
        session,
      );

      fulfilledOrder = freshOrder;
    });
    if (!fulfilledOrder) throw AppError.notFound('Order not found');
    return { order: fulfilledOrder, alreadyFulfilled };
  } finally {
    await session.endSession();
  }
}

/** Expiry / failure: payment failed, order cancelled, listing released. Idempotent. */
export async function failOrder(orderId: string, reason: string): Promise<void> {
  const order = await Order.findById(orderId);
  if (!order || order.paymentStatus === 'paid' || order.status === 'cancelled') return;

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const fresh = await Order.findById(order._id).session(session);
      if (!fresh || fresh.paymentStatus === 'paid' || fresh.status === 'cancelled') return;
      await Payment.updateOne(
        { orderId: fresh._id, status: 'pending' },
        { $set: { status: 'failed', gatewayResponse: { reason } } },
        { session },
      );
      fresh.paymentStatus = 'failed';
      pushHistory(fresh, 'cancelled', reason);
      await fresh.save({ session });
      await releaseReservation(fresh.listingId, fresh.buyerId, session);
    });
  } finally {
    await session.endSession();
  }
}

export async function getPaymentForOrder(orderId: string): Promise<PaymentDocument | null> {
  return Payment.findOne({ orderId }).sort({ createdAt: -1 });
}

/** Admin refund through the Stripe API; updates order + payment. */
export async function refundOrder(orderId: string): Promise<OrderDocument> {
  const order = await Order.findById(orderId);
  if (!order) throw AppError.notFound('Order not found');
  if (order.paymentStatus !== 'paid') throw AppError.badRequest('Order is not paid');

  const payment = await getPaymentForOrder(orderId);
  if (!payment) throw AppError.notFound('Payment not found');
  if (payment.status === 'refunded') throw AppError.badRequest('Payment already refunded');

  const paymentIntentId = payment.stripePaymentIntentId ?? payment.transactionId;
  const stripe = getStripe();
  const refund = await stripe.refunds.create(
    { payment_intent: paymentIntentId },
    { idempotencyKey: `bechedaw-refund-${order.id}` },
  );

  const session = await mongoose.startSession();
  try {
    let updated: OrderDocument | null = null;
    await session.withTransaction(async () => {
      const fresh = await Order.findById(order._id).session(session);
      const freshPayment = await Payment.findById(payment._id).session(session);
      if (!fresh || !freshPayment) throw AppError.notFound('Order or payment not found');
      freshPayment.status = 'refunded';
      freshPayment.gatewayResponse = { refundId: refund.id, status: refund.status };
      await freshPayment.save({ session });
      fresh.paymentStatus = 'refunded';
      fresh.refundRequested = false;
      pushHistory(fresh, 'refunded', 'Refunded by admin via Stripe');
      await fresh.save({ session });
      updated = fresh;
      await createNotification(
        {
          userId: fresh.buyerId,
          type: 'refund',
          message: `Your refund of BDT ${fresh.amount} has been processed.`,
          link: `/orders/${fresh.id}`,
        },
        session,
      );
    });
    if (!updated) throw AppError.notFound('Order not found');
    return updated;
  } finally {
    await session.endSession();
  }
}

/** Retrieve a Checkout Session from Stripe (callback). */
export async function retrieveSession(sessionId: string): Promise<Stripe.Checkout.Session> {
  return getStripe().checkout.sessions.retrieve(sessionId);
}
