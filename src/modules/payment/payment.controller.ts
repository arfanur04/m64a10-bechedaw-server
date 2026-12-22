import type { NextFunction, Request, Response } from 'express';
import type Stripe from 'stripe';
import { env } from '../../config/env.js';
import { getStripe } from '../../config/stripe.js';
import { AppError } from '../../shared/AppError.js';
import { asyncHandler } from '../../shared/asyncHandler.js';
import { sendResponse } from '../../shared/sendResponse.js';
import { getOrderForUser } from '../order/order.service.js';
import * as paymentService from './payment.service.js';
import type { CheckoutInput } from './payment.validation.js';

const requireUser = (req: Request) => {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user;
};

export const createCheckout = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  const input = (req.validated?.body ?? req.body) as CheckoutInput;
  const serverBaseUrl = `${req.protocol}://${req.get('host')}`;
  const result = await paymentService.createCheckout(user.id, input, serverBaseUrl);
  sendResponse(res, { statusCode: 201, message: 'Checkout session created', data: result });
});

export const getPaymentForOrder = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  const order = await getOrderForUser(req.params.orderId as string, user.id, user.role === 'admin');
  const payment = await paymentService.getPaymentForOrder(order.id);
  sendResponse(res, { message: 'Payment retrieved', data: payment });
});

/**
 * GET /payments/callback?session_id= — Stripe redirects the buyer here after
 * checkout. We retrieve the session from Stripe, fulfill idempotently, then
 * redirect to the frontend.
 */
export const paymentCallback = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = typeof req.query.session_id === 'string' ? req.query.session_id : '';
  if (!sessionId) throw AppError.badRequest('Missing session_id');

  const session = await paymentService.retrieveSession(sessionId);
  const orderId = session.metadata?.orderId ?? '';
  const paid = session.payment_status === 'paid';

  if (paid && orderId) {
    await paymentService.fulfillOrder({
      orderId,
      stripeSessionId: session.id,
      amountTotal: session.amount_total,
      paymentIntentId:
        typeof session.payment_intent === 'string' ? session.payment_intent : null,
      paymentStatus: session.payment_status,
    });
  }

  const target = paid
    ? `${env.CLIENT_URL}/payment/success?orderId=${orderId}&session_id=${session.id}`
    : `${env.CLIENT_URL}/payment/cancelled?orderId=${orderId}`;
  res.redirect(303, target);
});

/**
 * Stripe webhook. Mounted with `express.raw` BEFORE `express.json` in app.ts
 * so the raw body is available for signature verification.
 */
export const paymentWebhook = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body ?? ''));
    const signature = req.get('stripe-signature') ?? '';
    if (!env.STRIPE_WEBHOOK_SECRET) throw AppError.badRequest('Webhook secret not configured');

    let event: Stripe.Event;
    try {
      event = getStripe().webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
    } catch {
      res.status(400).json({ success: false, message: 'Invalid webhook signature' });
      return;
    }

    const obj = event.data.object as Stripe.Checkout.Session & {
      metadata?: { orderId?: string } | null;
    };

    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const orderId = obj.metadata?.orderId ?? '';
        if (orderId && obj.payment_status === 'paid') {
          await paymentService.fulfillOrder({
            orderId,
            stripeSessionId: obj.id,
            amountTotal: obj.amount_total ?? null,
            paymentIntentId: typeof obj.payment_intent === 'string' ? obj.payment_intent : null,
            paymentStatus: obj.payment_status,
          });
        }
        break;
      }
      case 'checkout.session.expired': {
        const orderId = obj.metadata?.orderId ?? '';
        if (orderId) await paymentService.failOrder(orderId, 'Checkout session expired');
        break;
      }
      case 'payment_intent.payment_failed': {
        const orderId = obj.metadata?.orderId ?? '';
        if (orderId) await paymentService.failOrder(orderId, 'Payment failed');
        break;
      }
      default:
        break;
    }

    res.status(200).json({ received: true });
  } catch (err) {
    next(err);
  }
};
