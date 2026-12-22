import request from 'supertest';
import Stripe from 'stripe';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { setStripeClientForTesting } from '../src/config/stripe.js';
import { Category } from '../src/modules/category/category.model.js';
import { Listing } from '../src/modules/listing/listing.model.js';
import { Notification } from '../src/modules/notification/notification.model.js';
import { Order } from '../src/modules/order/order.model.js';
import { Payment } from '../src/modules/payment/payment.model.js';
import { createUser, resetDb, setupTestDb, teardownTestDb, authHeader } from './helpers.js';

const WEBHOOK_SECRET = 'whsec_test_secret';
env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;

const realStripe = new Stripe('sk_test_fake');
interface FakeSession {
  id: string;
  url: string;
  amount_total: number;
  payment_status: string;
  payment_intent: string;
  metadata: { orderId: string };
}
const sessions = new Map<string, FakeSession>();
let createCalls: Record<string, unknown>[] = [];
let counter = 0;

const fakeStripe = {
  checkout: {
    sessions: {
      create: async (params: Record<string, unknown>) => {
        createCalls.push(params);
        counter += 1;
        const lineItems = params.line_items as { price_data: { unit_amount: number } }[];
        const session: FakeSession = {
          id: `cs_test_${counter}`,
          url: `https://checkout.stripe.com/pay/cs_test_${counter}`,
          amount_total: lineItems[0]!.price_data.unit_amount,
          payment_status: 'unpaid',
          payment_intent: `pi_test_${counter}`,
          metadata: (params.metadata as { orderId: string }) ?? { orderId: '' },
        };
        sessions.set(session.id, session);
        return session;
      },
      retrieve: async (id: string) => {
        const s = sessions.get(id);
        if (!s) throw new Error('No such session');
        return { ...s, payment_status: 'paid' };
      },
    },
  },
  refunds: { create: async () => ({ id: 're_test_1', status: 'succeeded' }) },
  webhooks: realStripe.webhooks,
};

beforeAll(async () => {
  await setupTestDb();
  setStripeClientForTesting(fakeStripe as unknown as Stripe);
});
afterAll(async () => {
  setStripeClientForTesting(null);
  await teardownTestDb();
});
beforeEach(async () => {
  await resetDb();
  sessions.clear();
  createCalls = [];
  counter = 0;
});

async function setupListing() {
  const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
  const buyer = await createUser();
  const buyer2 = await createUser();
  const cat = await Category.create({ name: 'Phones' });
  const listing = await Listing.create({
    title: 'Pixel 7',
    description: 'Good condition',
    images: [],
    price: 30000,
    categoryId: cat._id,
    condition: 'used',
    location: 'Dhaka',
    sellerId: seller.id,
    status: 'active',
  });
  return { seller, buyer, buyer2, listing };
}

const shipping = { name: 'Buyer', phone: '01xxx', address: 'House 1, Dhaka' };

async function checkout(token: string, listingId: string, extra: Record<string, unknown> = {}) {
  return request(app)
    .post('/api/v1/payments/checkout')
    .set(authHeader(token))
    .send({ listingId, shippingAddress: shipping, ...extra });
}

function signedEvent(payloadObj: Record<string, unknown>) {
  const payload = JSON.stringify(payloadObj);
  const header = realStripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return { payload, header };
}

describe('stripe checkout', () => {
  it('charges DB price x100 in bdt and ignores client-sent price', async () => {
    const { buyer, listing } = await setupListing();
    const res = await checkout(buyer.token, listing.id, { amount: 1, price: 1 });
    expect(res.status).toBe(201);
    expect(res.body.data.amount).toBe(30000);

    const params = createCalls[0]!;
    const items = params.line_items as { price_data: { currency: string; unit_amount: number } }[];
    expect(items[0]!.price_data.currency).toBe('bdt');
    expect(items[0]!.price_data.unit_amount).toBe(30000 * 100);
    expect((params.metadata as { orderId: string }).orderId).toBe(res.body.data.orderId);
    const expiresAt = params.expires_at as number;
    expect(expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000) + 25 * 60);
  });

  it('two buyers on one listing: second gets 409 and no second session', async () => {
    const { buyer, buyer2, listing } = await setupListing();
    const first = await checkout(buyer.token, listing.id);
    expect(first.status).toBe(201);
    const second = await checkout(buyer2.token, listing.id);
    expect(second.status).toBe(409);
    expect(createCalls).toHaveLength(1);
  });

  it('seller cannot checkout own listing', async () => {
    const { seller, listing } = await setupListing();
    const res = await checkout(seller.token, listing.id);
    expect(res.status).toBe(400);
  });
});

describe('webhook fulfillment', () => {
  it('duplicate webhook is processed once', async () => {
    const { buyer, listing } = await setupListing();
    const co = await checkout(buyer.token, listing.id);
    const { orderId, sessionId } = co.body.data as { orderId: string; sessionId: string };

    const { payload, header } = signedEvent({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: sessionId,
          payment_status: 'paid',
          amount_total: 30000 * 100,
          payment_intent: 'pi_test_123',
          metadata: { orderId },
        },
      },
    });

    for (let i = 0; i < 2; i++) {
      const res = await request(app)
        .post('/api/v1/payments/webhook')
        .set('Content-Type', 'application/json')
        .set('stripe-signature', header)
        .send(payload);
      expect(res.status).toBe(200);
    }

    const order = await Order.findById(orderId);
    expect(order?.status).toBe('confirmed');
    expect(order?.paymentStatus).toBe('paid');
    expect(order?.statusHistory.filter((h) => h.status === 'confirmed')).toHaveLength(1);

    const payment = await Payment.findOne({ orderId });
    expect(payment?.status).toBe('paid');
    expect(payment?.transactionId).toBe('pi_test_123');

    const sold = await Listing.findById(listing.id);
    expect(sold?.status).toBe('sold');

    const notices = await Notification.find({ userId: buyer.id, type: 'payment_success' });
    expect(notices).toHaveLength(1);
  });

  it('bad signature returns 400', async () => {
    const res = await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', 't=1,v1=bad')
      .send('{}');
    expect(res.status).toBe(400);
  });

  it('expired session fails payment, cancels order, releases listing', async () => {
    const { buyer, buyer2, listing } = await setupListing();
    const co = await checkout(buyer.token, listing.id);
    const { orderId, sessionId } = co.body.data as { orderId: string; sessionId: string };

    const { payload, header } = signedEvent({
      id: 'evt_expired',
      type: 'checkout.session.expired',
      data: { object: { id: sessionId, metadata: { orderId } } },
    });
    const res = await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', header)
      .send(payload);
    expect(res.status).toBe(200);

    const order = await Order.findById(orderId);
    expect(order?.status).toBe('cancelled');
    expect(order?.paymentStatus).toBe('failed');
    const payment = await Payment.findOne({ orderId });
    expect(payment?.status).toBe('failed');
    const freshListing = await Listing.findById(listing.id);
    expect(freshListing?.reservedBy).toBeFalsy();

    const retry = await checkout(buyer2.token, listing.id);
    expect(retry.status).toBe(201);
  });
});

describe('callback', () => {
  it('retrieves session, fulfills, and redirects to frontend success', async () => {
    const { buyer, listing } = await setupListing();
    const co = await checkout(buyer.token, listing.id);
    const { orderId, sessionId } = co.body.data as { orderId: string; sessionId: string };

    const res = await request(app).get(`/api/v1/payments/callback?session_id=${sessionId}`);
    expect(res.status).toBe(303);
    expect(res.headers.location).toContain('/payment/success');
    expect(res.headers.location).toContain(orderId);

    const order = await Order.findById(orderId);
    expect(order?.status).toBe('confirmed');
    expect(order?.paymentStatus).toBe('paid');
  });
});
