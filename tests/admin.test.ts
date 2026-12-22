import mongoose from 'mongoose';
import request from 'supertest';
import type Stripe from 'stripe';
import app from '../src/app.js';
import { setStripeClientForTesting } from '../src/config/stripe.js';
import { Category } from '../src/modules/category/category.model.js';
import { Listing } from '../src/modules/listing/listing.model.js';
import { Notification } from '../src/modules/notification/notification.model.js';
import { Order } from '../src/modules/order/order.model.js';
import { Payment } from '../src/modules/payment/payment.model.js';
import { SellerApplication } from '../src/modules/sellerApplication/sellerApplication.model.js';
import { User } from '../src/modules/user/user.model.js';
import { createUser, resetDb, setupTestDb, teardownTestDb, authHeader } from './helpers.js';

let refundCalls: Record<string, unknown>[] = [];

beforeAll(async () => {
  await setupTestDb();
  setStripeClientForTesting({
    refunds: {
      create: async (params: Record<string, unknown>) => {
        refundCalls.push(params);
        return { id: 're_test_1', status: 'succeeded' };
      },
    },
  } as unknown as Stripe);
});
afterAll(async () => {
  setStripeClientForTesting(null);
  await teardownTestDb();
});
beforeEach(async () => {
  await resetDb();
  refundCalls = [];
});

describe('admin guard', () => {
  it('non-admin gets 403', async () => {
    const user = await createUser({ role: 'user' });
    const res = await request(app).get('/api/v1/admin/users').set(authHeader(user.token));
    expect(res.status).toBe(403);
  });
});

describe('admin users', () => {
  it('searches users and can ban (banned user then gets 403) and promote', async () => {
    const admin = await createUser({ role: 'admin' });
    const target = await createUser({ name: 'Bad Actor' });

    const search = await request(app)
      .get('/api/v1/admin/users?search=Bad')
      .set(authHeader(admin.token));
    expect(search.body.data.some((u: { email: string }) => u.email === target.email)).toBe(true);

    const banned = await request(app)
      .patch(`/api/v1/admin/users/${target.id}/ban`)
      .set(authHeader(admin.token))
      .send({ isBanned: true });
    expect(banned.status).toBe(200);

    const me = await request(app).get('/api/v1/users/me').set(authHeader(target.token));
    expect(me.status).toBe(403);

    const promoted = await request(app)
      .patch(`/api/v1/admin/users/${target.id}/role`)
      .set(authHeader(admin.token))
      .send({ role: 'seller' });
    expect(promoted.status).toBe(200);
    expect(promoted.body.data.sellerStatus).toBe('approved');
  });

  it('admin cannot ban themselves', async () => {
    const admin = await createUser({ role: 'admin' });
    const res = await request(app)
      .patch(`/api/v1/admin/users/${admin.id}/ban`)
      .set(authHeader(admin.token))
      .send({ isBanned: true });
    expect(res.status).toBe(400);
  });
});

describe('admin seller applications + listings', () => {
  it('approving an application approves the seller and notifies', async () => {
    const admin = await createUser({ role: 'admin' });
    const applicant = await createUser({ role: 'seller', sellerStatus: 'pending' });
    const application = await SellerApplication.create({
      userId: applicant.id,
      businessName: 'Shop',
      status: 'pending',
    });

    const res = await request(app)
      .patch(`/api/v1/admin/seller-applications/${application.id}/review`)
      .set(authHeader(admin.token))
      .send({ decision: 'approved' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('approved');

    const user = await User.findById(applicant.id);
    expect(user?.sellerStatus).toBe('approved');
    const notifs = await Notification.find({ userId: applicant.id, type: 'application_decision' });
    expect(notifs).toHaveLength(1);
  });

  it('approving a listing makes it active and notifies the seller', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const cat = await Category.create({ name: 'Phones' });
    const listing = await Listing.create({
      title: 'Pixel',
      description: 'x',
      images: [],
      price: 1000,
      categoryId: cat._id,
      condition: 'used',
      location: 'Dhaka',
      sellerId: seller.id,
      status: 'pending',
    });

    const res = await request(app)
      .patch(`/api/v1/admin/listings/${listing.id}/status`)
      .set(authHeader(admin.token))
      .send({ status: 'active' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('active');

    const notifs = await Notification.find({ userId: seller.id, type: 'listing_decision' });
    expect(notifs).toHaveLength(1);
  });
});

describe('admin refunds + transactions', () => {
  it('refund goes through Stripe API and updates order + payment', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const buyer = await createUser();
    const order = await Order.create({
      buyerId: buyer.id,
      sellerId: seller.id,
      listingId: new mongoose.Types.ObjectId(),
      listingSnapshot: { title: 'Pixel', price: 30000 },
      amount: 30000,
      status: 'confirmed',
      paymentStatus: 'paid',
      shippingAddress: 'Dhaka',
      refundRequested: true,
      statusHistory: [],
    });
    await Payment.create({
      orderId: order._id,
      transactionId: 'pi_test_9',
      stripeSessionId: 'cs_test_9',
      stripePaymentIntentId: 'pi_test_9',
      amount: 30000,
      method: 'stripe',
      status: 'paid',
    });

    const res = await request(app)
      .post(`/api/v1/admin/orders/${order.id}/refund`)
      .set(authHeader(admin.token));
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('refunded');
    expect(res.body.data.paymentStatus).toBe('refunded');
    expect(refundCalls[0]?.payment_intent).toBe('pi_test_9');

    const tx = await request(app).get('/api/v1/admin/transactions').set(authHeader(admin.token));
    expect(tx.body.data.some((p: { status: string }) => p.status === 'refunded')).toBe(true);
  });
});
