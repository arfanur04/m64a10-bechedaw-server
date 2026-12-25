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

describe('admin orders search, filters and detail', () => {
  const makeOrder = async (
    buyer: { id: string },
    seller: { id: string },
    overrides: {
      title?: string;
      status?: 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled' | 'refunded';
      paymentStatus?: 'unpaid' | 'paid' | 'failed' | 'refunded';
      createdAt?: Date;
    } = {},
  ) => {
    const order = await Order.create({
      buyerId: buyer.id,
      sellerId: seller.id,
      listingId: new mongoose.Types.ObjectId(),
      listingSnapshot: { title: overrides.title ?? 'Pixel', price: 30000 },
      amount: 30000,
      status: overrides.status ?? 'confirmed',
      paymentStatus: overrides.paymentStatus ?? 'paid',
      shippingAddress: { name: 'Buyer', phone: '1', address: 'Dhaka' },
      statusHistory: [],
    });
    if (overrides.createdAt) {
      await Order.collection.updateOne({ _id: order._id }, { $set: { createdAt: overrides.createdAt } });
    }
    return order;
  };

  const listIds = async (admin: { token: string }, qs: string) => {
    const res = await request(app).get(`/api/v1/admin/orders?${qs}`).set(authHeader(admin.token));
    expect(res.status).toBe(200);
    return (res.body.data as Array<{ _id: string }>).map((o) => o._id);
  };

  it('searches by title, buyer name, full id and short suffix; input is regex-escaped', async () => {
    const admin = await createUser({ role: 'admin' });
    const buyer = await createUser({ name: 'BuyerZzunique' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const order = await makeOrder(buyer, seller, { title: 'Pixel 8 Pro' });
    await makeOrder(buyer, seller, { title: 'Samsung Galaxy' });

    expect(await listIds(admin, 'search=Pixel')).toContain(order.id);
    expect(await listIds(admin, 'search=BuyerZzunique')).toContain(order.id);
    expect(await listIds(admin, `search=${order.id}`)).toEqual([order.id]);
    expect(await listIds(admin, `search=${order.id.slice(-6)}`)).toContain(order.id);
    // Escaped: "P.*" is a literal, so it must not match the Pixel title.
    expect(await listIds(admin, 'search=P.*')).not.toContain(order.id);
  });

  it('filters by status and paymentStatus together', async () => {
    const admin = await createUser({ role: 'admin' });
    const buyer = await createUser();
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const match = await makeOrder(buyer, seller, { status: 'shipped', paymentStatus: 'paid' });
    await makeOrder(buyer, seller, { status: 'shipped', paymentStatus: 'unpaid' });
    await makeOrder(buyer, seller, { status: 'delivered', paymentStatus: 'paid' });

    expect(await listIds(admin, 'status=shipped&paymentStatus=paid')).toEqual([match.id]);
  });

  it('date range uses Bangladesh time (UTC+6) whole days', async () => {
    const admin = await createUser({ role: 'admin' });
    const buyer = await createUser();
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    // 2026-01-01T19:30Z == 2026-01-02 01:30 in Bangladesh.
    const jan2Bd = await makeOrder(buyer, seller, { createdAt: new Date('2026-01-01T19:30:00Z') });
    // 2026-01-01T17:00Z == 2026-01-01 23:00 in Bangladesh.
    const jan1Bd = await makeOrder(buyer, seller, { createdAt: new Date('2026-01-01T17:00:00Z') });

    const jan2 = await listIds(admin, 'dateFrom=2026-01-02&dateTo=2026-01-02');
    expect(jan2).toContain(jan2Bd.id);
    expect(jan2).not.toContain(jan1Bd.id);
    const jan1 = await listIds(admin, 'dateFrom=2026-01-01&dateTo=2026-01-01');
    expect(jan1).toContain(jan1Bd.id);
    expect(jan1).not.toContain(jan2Bd.id);
  });

  it('detail returns populated buyer/seller and payment, never password fields', async () => {
    const admin = await createUser({ role: 'admin' });
    const buyer = await createUser({ name: 'Detail Buyer' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved', name: 'Detail Seller' });
    const order = await makeOrder(buyer, seller);
    await Payment.create({
      orderId: order._id,
      transactionId: 'pi_detail_1',
      stripeSessionId: 'cs_detail_1',
      amount: 30000,
      method: 'stripe',
      status: 'paid',
    });
    await User.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(buyer.id) },
      { $set: { password: 'sentinel-hash-value', passwordText: 'sentinel-plain-value' } },
    );

    const res = await request(app).get(`/api/v1/admin/orders/${order.id}`).set(authHeader(admin.token));
    expect(res.status).toBe(200);
    expect(res.body.data.buyerId.name).toBe('Detail Buyer');
    expect(res.body.data.sellerId.name).toBe('Detail Seller');
    expect(res.body.data.payment.transactionId).toBe('pi_detail_1');
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('sentinel-hash-value');
    expect(serialized).not.toContain('sentinel-plain-value');
    expect(serialized).not.toContain('"password"');
    expect(serialized).not.toContain('"passwordText"');

    const missing = await request(app).get('/api/v1/admin/orders/not-an-id').set(authHeader(admin.token));
    expect(missing.status).toBe(404);
  });
});

describe('admin user detail', () => {
  it('returns profile plus purchase and sales orders, never password fields', async () => {
    const admin = await createUser({ role: 'admin' });
    const target = await createUser({ name: 'Detail Target', role: 'seller', sellerStatus: 'approved' });
    const other = await createUser({ name: 'Counterparty' });
    const mk = (buyerId: string, sellerId: string, title: string) =>
      Order.create({
        buyerId,
        sellerId,
        listingId: new mongoose.Types.ObjectId(),
        listingSnapshot: { title, price: 1000 },
        amount: 1000,
        status: 'delivered',
        paymentStatus: 'paid',
        shippingAddress: 'Dhaka',
        statusHistory: [],
      });
    const purchase = await mk(target.id, other.id, 'Bought Item');
    const sale = await mk(other.id, target.id, 'Sold Item');
    await User.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(target.id) },
      { $set: { password: 'sentinel-hash-value', passwordText: 'sentinel-plain-value' } },
    );

    const res = await request(app).get(`/api/v1/admin/users/${target.id}`).set(authHeader(admin.token));
    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe(target.email);
    expect((res.body.data.purchases as Array<{ _id: string }>).map((o) => o._id)).toContain(purchase.id);
    expect((res.body.data.purchases as Array<{ _id: string }>).map((o) => o._id)).not.toContain(sale.id);
    expect((res.body.data.sales as Array<{ _id: string }>).map((o) => o._id)).toContain(sale.id);

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('sentinel-hash-value');
    expect(serialized).not.toContain('sentinel-plain-value');
    expect(serialized).not.toContain('"password"');
    expect(serialized).not.toContain('"passwordText"');

    const missing = await request(app).get('/api/v1/admin/users/not-an-id').set(authHeader(admin.token));
    expect(missing.status).toBe(404);
    const forbidden = await request(app).get(`/api/v1/admin/users/${target.id}`).set(authHeader(other.token));
    expect(forbidden.status).toBe(403);
  });
});

describe('admin listings sorting', () => {
  it('sorts by newest (default), price asc/desc and views via backend', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const cat = await Category.create({ name: 'Electronics' });
    const mk = async (title: string, price: number, views: number, createdMs: number) => {
      const listing = await Listing.create({
        title,
        description: 'Sort test',
        price,
        views,
        categoryId: cat.id,
        condition: 'used',
        location: 'Dhaka',
        sellerId: seller.id,
        status: 'active',
      });
      await Listing.collection.updateOne({ _id: listing._id }, { $set: { createdAt: new Date(createdMs) } });
      return listing;
    };
    const a = await mk('Expensive', 300, 5, 3000);
    const b = await mk('Cheap', 100, 50, 1000);
    const c = await mk('Middle', 200, 10, 2000);

    const ids = async (qs: string) => {
      const res = await request(app).get(`/api/v1/admin/listings?${qs}`).set(authHeader(admin.token));
      expect(res.status).toBe(200);
      return (res.body.data as Array<{ _id: string }>).map((l) => l._id);
    };
    expect(await ids('sort=price_asc')).toEqual([b.id, c.id, a.id]);
    expect(await ids('sort=price_desc')).toEqual([a.id, c.id, b.id]);
    expect(await ids('sort=views')).toEqual([b.id, c.id, a.id]);
    expect(await ids('sort=newest')).toEqual([a.id, c.id, b.id]);
    expect(await ids('')).toEqual([a.id, c.id, b.id]);
  });
});
