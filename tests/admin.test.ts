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
import { Review } from '../src/modules/review/review.model.js';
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

  it('admin cannot ban another admin', async () => {
    const admin = await createUser({ role: 'admin' });
    const otherAdmin = await createUser({ role: 'admin' });
    const res = await request(app)
      .patch(`/api/v1/admin/users/${otherAdmin.id}/ban`)
      .set(authHeader(admin.token))
      .send({ isBanned: true });
    expect(res.status).toBe(400);
    const target = await User.findById(otherAdmin.id);
    expect(target?.isBanned).toBe(false);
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

  it('setting a listing back to pending moves it out of live and notifies the seller', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const cat = await Category.create({ name: 'Phones' });
    const listing = await Listing.create({
      title: 'Galaxy',
      description: 'x',
      images: [],
      price: 2000,
      categoryId: cat._id,
      condition: 'used',
      location: 'Dhaka',
      sellerId: seller.id,
      status: 'active',
    });

    const res = await request(app)
      .patch(`/api/v1/admin/listings/${listing.id}/status`)
      .set(authHeader(admin.token))
      .send({ status: 'pending' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('pending');

    const notifs = await Notification.find({ userId: seller.id, type: 'listing_decision' });
    expect(notifs).toHaveLength(1);
    expect(notifs[0]?.message).toContain('pending review');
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

describe('seller applications backfill for legacy sellers', () => {
  it('lists a seller with no application, creating it once (idempotent)', async () => {
    const admin = await createUser({ role: 'admin' });
    const legacy = await createUser({
      name: 'Legacy Seller',
      role: 'seller',
      sellerStatus: 'approved',
      businessName: 'Legacy Biz',
    });
    expect(await SellerApplication.countDocuments({ userId: legacy.id })).toBe(0);

    const res = await request(app).get('/api/v1/admin/seller-applications').set(authHeader(admin.token));
    expect(res.status).toBe(200);
    const row = (res.body.data as Array<{ userId: string; businessName: string; status: string; source?: string }>).find(
      (a) => a.userId === legacy.id,
    );
    expect(row?.businessName).toBe('Legacy Biz');
    expect(row?.status).toBe('approved');
    expect(row?.source).toBe('register');

    const again = await request(app).get('/api/v1/admin/seller-applications').set(authHeader(admin.token));
    const rows = (again.body.data as Array<{ _id: string; userId: string }>).filter((a) => a.userId === legacy.id);
    expect(rows).toHaveLength(1);

    // The backfilled application is actionable like any other.
    const rejected = await request(app)
      .patch(`/api/v1/admin/seller-applications/${rows[0]?._id}/review`)
      .set(authHeader(admin.token))
      .send({ decision: 'rejected' });
    expect(rejected.status).toBe(200);
    expect((await User.findById(legacy.id))?.role).toBe('user');
  });
});

describe('admin search and filters via API', () => {
  it('seller applications: search by business or owner name, combined with status', async () => {
    const admin = await createUser({ role: 'admin' });
    const alpha = await createUser({ name: 'OwnerAlpha' });
    const beta = await createUser({ name: 'OwnerBeta' });
    const a1 = await SellerApplication.create({ userId: alpha.id, businessName: 'Alpha Gadgets', status: 'pending' });
    await SellerApplication.create({ userId: beta.id, businessName: 'Beta Goods', status: 'rejected' });

    const byOwner = await request(app)
      .get('/api/v1/admin/seller-applications?search=OwnerAlpha')
      .set(authHeader(admin.token));
    expect((byOwner.body.data as Array<{ _id: string }>).map((a) => a._id)).toEqual([a1.id]);

    const byBusiness = await request(app)
      .get('/api/v1/admin/seller-applications?search=Beta')
      .set(authHeader(admin.token));
    expect((byBusiness.body.data as Array<{ _id: string }>).map((a) => a._id)).not.toContain(a1.id);
    expect(byBusiness.body.data).toHaveLength(1);

    const combined = await request(app)
      .get('/api/v1/admin/seller-applications?status=rejected&search=OwnerAlpha')
      .set(authHeader(admin.token));
    expect(combined.body.data).toHaveLength(0);
  });

  it('transactions: search by transactionId and order suffix, combined with status', async () => {
    const admin = await createUser({ role: 'admin' });
    const orderId = new mongoose.Types.ObjectId();
    await Payment.create({
      orderId,
      transactionId: 'pi_alpha_1',
      stripeSessionId: 'cs_a',
      amount: 100,
      method: 'stripe',
      status: 'paid',
    });
    await Payment.create({
      orderId: new mongoose.Types.ObjectId(),
      transactionId: 'pi_beta_2',
      stripeSessionId: 'cs_b',
      amount: 200,
      method: 'stripe',
      status: 'failed',
    });

    const byTxn = await request(app).get('/api/v1/admin/transactions?search=alpha').set(authHeader(admin.token));
    expect((byTxn.body.data as Array<{ transactionId: string }>).map((p) => p.transactionId)).toEqual(['pi_alpha_1']);

    const byOrder = await request(app)
      .get(`/api/v1/admin/transactions?search=${orderId.toHexString().slice(-6)}`)
      .set(authHeader(admin.token));
    expect((byOrder.body.data as Array<{ transactionId: string }>).map((p) => p.transactionId)).toEqual(['pi_alpha_1']);

    const combined = await request(app)
      .get('/api/v1/admin/transactions?status=failed&search=pi_')
      .set(authHeader(admin.token));
    expect((combined.body.data as Array<{ transactionId: string }>).map((p) => p.transactionId)).toEqual(['pi_beta_2']);
  });

  it('listings by sellerId only returns that seller across all statuses, paginated', async () => {
    const admin = await createUser({ role: 'admin' });
    const sellerA = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const sellerB = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const cat = await Category.create({ name: 'Electronics' });
    const mk = (sellerId: string, status: 'pending' | 'active' | 'rejected' | 'sold', n: number) =>
      Listing.create({
        title: `Item ${n}`,
        description: 'Filter test',
        price: 100,
        categoryId: cat.id,
        condition: 'used',
        location: 'Dhaka',
        sellerId,
        status,
      });
    const aListings = [await mk(sellerA.id, 'pending', 1), await mk(sellerA.id, 'active', 2), await mk(sellerA.id, 'rejected', 3), await mk(sellerA.id, 'sold', 4)];
    const bListing = await mk(sellerB.id, 'active', 5);
    const aIds = aListings.map((l) => l.id).sort();

    const all = await request(app)
      .get(`/api/v1/admin/listings?sellerId=${sellerA.id}&limit=100`)
      .set(authHeader(admin.token));
    expect(all.status).toBe(200);
    expect((all.body.data as Array<{ _id: string }>).map((l) => l._id).sort()).toEqual(aIds);
    expect(all.body.meta.total).toBe(4);

    const activeOnly = await request(app)
      .get(`/api/v1/admin/listings?sellerId=${sellerA.id}&status=active`)
      .set(authHeader(admin.token));
    expect((activeOnly.body.data as Array<{ _id: string }>).map((l) => l._id)).toEqual([aListings[1]?.id]);

    const page2 = await request(app)
      .get(`/api/v1/admin/listings?sellerId=${sellerA.id}&limit=2&page=2`)
      .set(authHeader(admin.token));
    expect(page2.body.data).toHaveLength(2);
    expect(page2.body.meta.total).toBe(4);
    expect((page2.body.data as Array<{ _id: string }>).map((l) => l._id)).not.toContain(bListing.id);

    const invalid = await request(app)
      .get('/api/v1/admin/listings?sellerId=not-an-id')
      .set(authHeader(admin.token));
    expect(invalid.status).toBe(200);
    expect(invalid.body.data).toEqual([]);
    expect(invalid.body.meta.total).toBe(0);
  });

  it('reviews: rating filter and search by comment or reviewer name', async () => {
    const admin = await createUser({ role: 'admin' });
    const reviewer = await createUser({ name: 'ReviewerZz' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const mk = (rating: number, comment: string) =>
      Review.create({
        orderId: new mongoose.Types.ObjectId(),
        reviewerId: reviewer.id,
        sellerId: seller.id,
        listingId: new mongoose.Types.ObjectId(),
        rating,
        comment,
      });
    const five = await mk(5, 'Great seller experience');
    await mk(1, 'Awful slower delivery');

    const byRating = await request(app).get('/api/v1/admin/reviews?rating=5').set(authHeader(admin.token));
    expect((byRating.body.data as Array<{ _id: string }>).map((r) => r._id)).toEqual([five.id]);

    const byComment = await request(app).get('/api/v1/admin/reviews?search=Great').set(authHeader(admin.token));
    expect((byComment.body.data as Array<{ _id: string }>).map((r) => r._id)).toEqual([five.id]);

    const byReviewer = await request(app).get('/api/v1/admin/reviews?search=ReviewerZz').set(authHeader(admin.token));
    expect(byReviewer.body.data).toHaveLength(2);
  });

  it('categories: search by name', async () => {
    await Category.create({ name: 'AlphaCat', isActive: true });
    await Category.create({ name: 'BetaCat', isActive: true });
    const res = await request(app).get('/api/v1/categories?search=alpha');
    expect(res.status).toBe(200);
    expect((res.body.data as Array<{ name: string }>).map((c) => c.name)).toEqual(['AlphaCat']);
  });
});
