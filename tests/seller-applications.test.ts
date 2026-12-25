import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { Category } from '../src/modules/category/category.model.js';
import { Listing } from '../src/modules/listing/listing.model.js';
import { Notification } from '../src/modules/notification/notification.model.js';
import { Order } from '../src/modules/order/order.model.js';
import { SellerApplication } from '../src/modules/sellerApplication/sellerApplication.model.js';
import { User } from '../src/modules/user/user.model.js';
import { createUser, resetDb, setupTestDb, teardownTestDb, authHeader } from './helpers.js';

beforeAll(setupTestDb);
afterAll(teardownTestDb);
beforeEach(resetDb);

describe('seller applications', () => {
  it('applying keeps role=user with sellerStatus=pending', async () => {
    const user = await createUser({ role: 'user' });
    const res = await request(app)
      .post('/api/v1/seller-applications')
      .set(authHeader(user.token))
      .send({ businessName: 'Rahim Traders', businessDescription: 'Used electronics' });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('pending');
    expect(res.body.data.source).toBe('apply');

    const dbUser = await User.findById(user.id);
    expect(dbUser?.role).toBe('user');
    expect(dbUser?.sellerStatus).toBe('pending');
  });

  it('second pending application returns 409', async () => {
    const user = await createUser();
    await request(app)
      .post('/api/v1/seller-applications')
      .set(authHeader(user.token))
      .send({ businessName: 'One' });
    const res = await request(app)
      .post('/api/v1/seller-applications')
      .set(authHeader(user.token))
      .send({ businessName: 'Two' });
    expect(res.status).toBe(409);
  });

  it('another user cannot read the application (403)', async () => {
    const owner = await createUser();
    const other = await createUser();
    const created = await request(app)
      .post('/api/v1/seller-applications')
      .set(authHeader(owner.token))
      .send({ businessName: 'Mine' });
    const res = await request(app)
      .get(`/api/v1/seller-applications/${created.body.data._id}`)
      .set(authHeader(other.token));
    expect(res.status).toBe(403);
  });
});

describe('admin seller application decisions', () => {
  const makeApplication = (userId: string, status: 'pending' | 'approved' | 'rejected' = 'pending') =>
    SellerApplication.create({ userId, businessName: 'Test Biz', status });

  const makeListing = async (sellerId: string, status: 'pending' | 'active' | 'sold') => {
    const cat = (await Category.findOne({ name: 'Electronics' })) ?? (await Category.create({ name: 'Electronics' }));
    return Listing.create({
      title: `Item ${status}`,
      description: 'Test listing',
      price: 1000,
      categoryId: cat.id,
      condition: 'used',
      location: 'Dhaka',
      sellerId,
      status,
    });
  };

  const makeOrder = async (
    sellerId: string,
    listingId: mongoose.Types.ObjectId,
    overrides: {
      status?: 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled' | 'refunded';
      paymentStatus?: 'unpaid' | 'paid' | 'failed' | 'refunded';
    } = {},
  ) => {
    const buyer = await createUser({ role: 'user' });
    return Order.create({
      buyerId: buyer.id,
      sellerId,
      listingId,
      listingSnapshot: { title: 'Item' },
      amount: 1000,
      status: overrides.status ?? 'confirmed',
      paymentStatus: overrides.paymentStatus ?? 'paid',
      shippingAddress: { name: 'Buyer', phone: '1', address: 'Dhaka' },
      refundRequested: false,
    });
  };

  const review = (adminToken: string, id: string, decision: string) =>
    request(app)
      .patch(`/api/v1/admin/seller-applications/${id}/review`)
      .set(authHeader(adminToken))
      .send({ decision });

  it('approve pending: seller role + approved status + notification', async () => {
    const admin = await createUser({ role: 'admin' });
    const user = await createUser({ role: 'user' });
    const appDoc = await makeApplication(user.id);

    const res = await review(admin.token, appDoc.id, 'approved');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('approved');
    expect(res.body.data.reviewedBy).toBe(admin.id);

    const dbUser = await User.findById(user.id);
    expect(dbUser?.role).toBe('seller');
    expect(dbUser?.sellerStatus).toBe('approved');
    const notification = await Notification.findOne({ userId: user.id, type: 'application_decision' });
    expect(notification).not.toBeNull();
  });

  it('reject pending: role=user, sellerStatus=rejected, application kept and listed under rejected filter', async () => {
    const admin = await createUser({ role: 'admin' });
    const user = await createUser({ role: 'user' });
    const appDoc = await makeApplication(user.id);

    const res = await review(admin.token, appDoc.id, 'rejected');
    expect(res.status).toBe(200);

    const kept = await SellerApplication.findById(appDoc.id);
    expect(kept?.status).toBe('rejected');
    const dbUser = await User.findById(user.id);
    expect(dbUser?.role).toBe('user');
    expect(dbUser?.sellerStatus).toBe('rejected');

    const list = await request(app)
      .get('/api/v1/admin/seller-applications?status=rejected')
      .set(authHeader(admin.token));
    expect(list.status).toBe(200);
    expect((list.body.data as Array<{ _id: string }>).map((a) => a._id)).toContain(appDoc.id);
  });

  it('reject approved hides active/pending listings but keeps sold listings and delivered orders', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const appDoc = await makeApplication(seller.id, 'approved');
    const active = await makeListing(seller.id, 'active');
    const pending = await makeListing(seller.id, 'pending');
    const sold = await makeListing(seller.id, 'sold');
    const deliveredOrder = await makeOrder(seller.id, active._id, { status: 'delivered' });

    const res = await review(admin.token, appDoc.id, 'rejected');
    expect(res.status).toBe(200);

    expect((await Listing.findById(active.id))?.status).toBe('rejected');
    expect((await Listing.findById(pending.id))?.status).toBe('rejected');
    expect((await Listing.findById(sold.id))?.status).toBe('sold');
    expect((await Order.findById(deliveredOrder.id))?.status).toBe('delivered');
    const dbUser = await User.findById(seller.id);
    expect(dbUser?.role).toBe('user');
    expect(dbUser?.sellerStatus).toBe('rejected');
  });

  it('reject approved with open paid orders is blocked and changes nothing', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const appDoc = await makeApplication(seller.id, 'approved');
    const listing = await makeListing(seller.id, 'active');
    await makeOrder(seller.id, listing._id, { status: 'shipped' });

    const res = await review(admin.token, appDoc.id, 'rejected');
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('not yet delivered or refunded');

    expect((await SellerApplication.findById(appDoc.id))?.status).toBe('approved');
    const dbUser = await User.findById(seller.id);
    expect(dbUser?.role).toBe('seller');
    expect(dbUser?.sellerStatus).toBe('approved');
    expect((await Listing.findById(listing.id))?.status).toBe('active');
  });

  it('can change an earlier decision: rejected -> approved, listings stay hidden', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const appDoc = await makeApplication(seller.id, 'approved');
    const active = await makeListing(seller.id, 'active');
    await review(admin.token, appDoc.id, 'rejected');

    const res = await review(admin.token, appDoc.id, 'approved');
    expect(res.status).toBe(200);
    const dbUser = await User.findById(seller.id);
    expect(dbUser?.role).toBe('seller');
    expect(dbUser?.sellerStatus).toBe('approved');
    expect((await Listing.findById(active.id))?.status).toBe('rejected');
  });

  it('delete approved: soft delete, buyer again, hidden from lists, can re-apply', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const appDoc = await makeApplication(seller.id, 'approved');
    const active = await makeListing(seller.id, 'active');

    const res = await request(app)
      .delete(`/api/v1/admin/seller-applications/${appDoc.id}`)
      .set(authHeader(admin.token));
    expect(res.status).toBe(200);

    const kept = await SellerApplication.findById(appDoc.id);
    expect(kept).not.toBeNull();
    expect(kept?.deletedAt).toBeTruthy();
    expect(kept?.deletedBy).toBe(admin.id);
    const dbUser = await User.findById(seller.id);
    expect(dbUser?.role).toBe('user');
    expect(dbUser?.sellerStatus).toBe('none');
    expect((await Listing.findById(active.id))?.status).toBe('rejected');

    const list = await request(app)
      .get('/api/v1/admin/seller-applications')
      .set(authHeader(admin.token));
    expect((list.body.data as Array<{ _id: string }>).map((a) => a._id)).not.toContain(appDoc.id);

    const reapply = await request(app)
      .post('/api/v1/seller-applications')
      .set(authHeader(seller.token))
      .send({ businessName: 'Again Biz' });
    expect(reapply.status).toBe(201);
  });

  it('delete approved with open paid orders is blocked', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const appDoc = await makeApplication(seller.id, 'approved');
    const listing = await makeListing(seller.id, 'sold');
    await makeOrder(seller.id, listing._id, { status: 'confirmed' });

    const res = await request(app)
      .delete(`/api/v1/admin/seller-applications/${appDoc.id}`)
      .set(authHeader(admin.token));
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('not yet delivered or refunded');
    expect((await SellerApplication.findById(appDoc.id))?.deletedAt).toBeUndefined();
  });

  it('non-admin cannot review or delete applications', async () => {
    const user = await createUser({ role: 'user' });
    const appDoc = await makeApplication(user.id);
    expect((await review(user.token, appDoc.id, 'approved')).status).toBe(403);
    const del = await request(app)
      .delete(`/api/v1/admin/seller-applications/${appDoc.id}`)
      .set(authHeader(user.token));
    expect(del.status).toBe(403);
  });
});

describe('seller role lifecycle + seller API enforcement', () => {
  it('Sell onboarding: role=seller + pending WITH a pending application', async () => {
    const user = await createUser({ role: 'user' });
    const res = await request(app)
      .post('/api/v1/users/onboarding')
      .set(authHeader(user.token))
      .send({ businessName: 'Onboard Biz' });
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('seller');
    expect(res.body.data.sellerStatus).toBe('pending');

    const application = await SellerApplication.findOne({ userId: user.id, status: 'pending' });
    expect(application).not.toBeNull();
    expect(application?.businessName).toBe('Onboard Biz');
    expect(application?.source).toBe('register');
  });

  it('pending applicant (role=user) is blocked from seller APIs', async () => {
    const user = await createUser({ role: 'user' });
    await request(app)
      .post('/api/v1/seller-applications')
      .set(authHeader(user.token))
      .send({ businessName: 'Pending Biz' });
    const cat = await Category.create({ name: 'Electronics' });

    const analytics = await request(app).get('/api/v1/analytics/seller').set(authHeader(user.token));
    expect(analytics.status).toBe(403);
    const orders = await request(app).get('/api/v1/orders?scope=seller').set(authHeader(user.token));
    expect(orders.status).toBe(403);
    const listing = await request(app)
      .post('/api/v1/listings')
      .set(authHeader(user.token))
      .send({
        title: 'iPhone 12',
        description: 'Lightly used iPhone 12, battery 88%',
        price: 45000,
        categoryId: cat.id,
        condition: 'used',
        location: 'Dhaka',
      });
    expect(listing.status).toBe(403);
  });

  it('rejected user is blocked from seller APIs but can apply again', async () => {
    const user = await createUser({ role: 'user', sellerStatus: 'rejected' });

    const analytics = await request(app).get('/api/v1/analytics/seller').set(authHeader(user.token));
    expect(analytics.status).toBe(403);
    const orders = await request(app).get('/api/v1/orders?scope=seller').set(authHeader(user.token));
    expect(orders.status).toBe(403);

    const reapply = await request(app)
      .post('/api/v1/seller-applications')
      .set(authHeader(user.token))
      .send({ businessName: 'Second Chance Biz' });
    expect(reapply.status).toBe(201);
    const dbUser = await User.findById(user.id);
    expect(dbUser?.role).toBe('user');
    expect(dbUser?.sellerStatus).toBe('pending');
  });
});

describe('reopening applications (decision=pending)', () => {
  const reviewPending = (adminToken: string, id: string) =>
    request(app)
      .patch(`/api/v1/admin/seller-applications/${id}/review`)
      .set(authHeader(adminToken))
      .send({ decision: 'pending' });

  const makeListing = async (sellerId: string, status: 'active' | 'pending' = 'active') => {
    const cat = (await Category.findOne({ name: 'Electronics' })) ?? (await Category.create({ name: 'Electronics' }));
    return Listing.create({
      title: 'Reopen Item',
      description: 'Test listing',
      price: 1000,
      categoryId: cat.id,
      condition: 'used',
      location: 'Dhaka',
      sellerId,
      status,
    });
  };

  it('reopen approved apply-source: pending, review stamps cleared, role=user, listings hidden, notified', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const appDoc = await SellerApplication.create({
      userId: seller.id,
      businessName: 'Reopen Biz',
      status: 'approved',
      source: 'apply',
      reviewedBy: admin.id,
      reviewedAt: new Date(),
    });
    const listing = await makeListing(seller.id);

    const res = await reviewPending(admin.token, appDoc.id);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('pending');

    const kept = await SellerApplication.findById(appDoc.id);
    expect(kept?.reviewedBy).toBeUndefined();
    expect(kept?.reviewedAt).toBeUndefined();
    const dbUser = await User.findById(seller.id);
    expect(dbUser?.role).toBe('user');
    expect(dbUser?.sellerStatus).toBe('pending');
    expect((await Listing.findById(listing.id))?.status).toBe('rejected');
    const notification = await Notification.findOne({ userId: seller.id, type: 'application_decision' });
    expect(notification?.message).toContain('reopened');
  });

  it('reopen approved register-source: role stays seller with sellerStatus=pending', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const appDoc = await SellerApplication.create({
      userId: seller.id,
      businessName: 'Register Biz',
      status: 'approved',
      source: 'register',
      reviewedBy: admin.id,
      reviewedAt: new Date(),
    });

    const res = await reviewPending(admin.token, appDoc.id);
    expect(res.status).toBe(200);
    const dbUser = await User.findById(seller.id);
    expect(dbUser?.role).toBe('seller');
    expect(dbUser?.sellerStatus).toBe('pending');
  });

  it('missing source is inferred: with NID -> apply (user), without NID -> register (seller)', async () => {
    const admin = await createUser({ role: 'admin' });
    const noNidSeller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const nidSeller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const insertLegacy = async (userId: string, nidPublicId?: string) => {
      const now = new Date();
      const { insertedId } = await SellerApplication.collection.insertOne({
        userId,
        businessName: 'Legacy Biz',
        status: 'approved',
        reviewedBy: admin.id,
        reviewedAt: now,
        ...(nidPublicId ? { nidPublicId } : {}),
        createdAt: now,
        updatedAt: now,
      });
      return insertedId;
    };
    const noNidApp = await insertLegacy(noNidSeller.id);
    const nidApp = await insertLegacy(nidSeller.id, 'bechedaw/nid/doc1');

    expect((await reviewPending(admin.token, String(noNidApp))).status).toBe(200);
    expect((await reviewPending(admin.token, String(nidApp))).status).toBe(200);
    expect((await User.findById(noNidSeller.id))?.role).toBe('seller');
    expect((await User.findById(nidSeller.id))?.role).toBe('user');
  });

  it('reopen is blocked when another pending or approved application exists', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    await SellerApplication.create({ userId: seller.id, businessName: 'Current Biz', status: 'approved', source: 'apply' });
    const oldRejected = await SellerApplication.create({
      userId: seller.id,
      businessName: 'Old Biz',
      status: 'rejected',
      source: 'apply',
    });

    const res = await reviewPending(admin.token, oldRejected.id);
    expect(res.status).toBe(409);
    expect((await SellerApplication.findById(oldRejected.id))?.status).toBe('rejected');
  });

  it('reopen approved with open paid orders is blocked and changes nothing', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const buyer = await createUser();
    const appDoc = await SellerApplication.create({
      userId: seller.id,
      businessName: 'Blocked Biz',
      status: 'approved',
      source: 'apply',
      reviewedBy: admin.id,
      reviewedAt: new Date(),
    });
    const listing = await makeListing(seller.id);
    await Order.create({
      buyerId: buyer.id,
      sellerId: seller.id,
      listingId: listing._id,
      listingSnapshot: { title: 'Reopen Item' },
      amount: 1000,
      status: 'shipped',
      paymentStatus: 'paid',
      shippingAddress: 'Dhaka',
      statusHistory: [],
    });

    const res = await reviewPending(admin.token, appDoc.id);
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('not yet delivered or refunded');
    expect((await SellerApplication.findById(appDoc.id))?.status).toBe('approved');
    expect((await User.findById(seller.id))?.role).toBe('seller');
  });
});

describe('owner cancels a pending application', () => {
  const cancel = (token: string, id: string) =>
    request(app).delete(`/api/v1/seller-applications/${id}`).set(authHeader(token));

  it('owner cancels pending form application: soft-deleted, back to plain buyer, can re-apply', async () => {
    const admin = await createUser({ role: 'admin' });
    const user = await createUser({ role: 'user' });
    const created = await request(app)
      .post('/api/v1/seller-applications')
      .set(authHeader(user.token))
      .send({ businessName: 'Cancel Biz' });
    expect(created.status).toBe(201);
    const id = created.body.data._id as string;

    const res = await cancel(user.token, id);
    expect(res.status).toBe(200);

    const kept = await SellerApplication.findById(id);
    expect(kept).not.toBeNull();
    expect(kept?.deletedAt).toBeTruthy();
    expect(kept?.deletedBy).toBe(user.id);
    const dbUser = await User.findById(user.id);
    expect(dbUser?.role).toBe('user');
    expect(dbUser?.sellerStatus).toBe('none');

    const adminList = await request(app)
      .get('/api/v1/admin/seller-applications')
      .set(authHeader(admin.token));
    expect((adminList.body.data as Array<{ _id: string }>).map((a) => a._id)).not.toContain(id);

    const reapply = await request(app)
      .post('/api/v1/seller-applications')
      .set(authHeader(user.token))
      .send({ businessName: 'Cancel Biz Again' });
    expect(reapply.status).toBe(201);
  });

  it('owner cancels a Sell-registration pending application: seller role cleared to user', async () => {
    const user = await createUser({ role: 'user' });
    await request(app)
      .post('/api/v1/users/onboarding')
      .set(authHeader(user.token))
      .send({ businessName: 'Sell Biz' });
    const application = await SellerApplication.findOne({ userId: user.id, status: 'pending' });
    expect(application).not.toBeNull();

    const res = await cancel(user.token, String(application?._id));
    expect(res.status).toBe(200);
    const dbUser = await User.findById(user.id);
    expect(dbUser?.role).toBe('user');
    expect(dbUser?.sellerStatus).toBe('none');
  });

  it('non-owner cannot cancel (403); cancelling twice is 404', async () => {
    const owner = await createUser({ role: 'user' });
    const other = await createUser({ role: 'user' });
    const created = await request(app)
      .post('/api/v1/seller-applications')
      .set(authHeader(owner.token))
      .send({ businessName: 'Mine Biz' });
    const id = created.body.data._id as string;

    expect((await cancel(other.token, id)).status).toBe(403);
    expect((await SellerApplication.findById(id))?.deletedAt).toBeUndefined();

    expect((await cancel(owner.token, id)).status).toBe(200);
    expect((await cancel(owner.token, id)).status).toBe(404);
  });

  it('cancelling an already-decided application is rejected (409) and changes nothing', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const appDoc = await SellerApplication.create({
      userId: seller.id,
      businessName: 'Decided Biz',
      status: 'approved',
      source: 'apply',
    });

    const res = await cancel(seller.token, appDoc.id);
    expect(res.status).toBe(409);
    const kept = await SellerApplication.findById(appDoc.id);
    expect(kept?.deletedAt).toBeUndefined();
    expect(kept?.status).toBe('approved');
    const dbUser = await User.findById(seller.id);
    expect(dbUser?.role).toBe('seller');
    expect(dbUser?.sellerStatus).toBe('approved');
    void admin;
  });
});

describe('NID document access', () => {
  it('owner and admin get a signed URL; strangers 403; missing document 404; raw references never serialized', async () => {
    const admin = await createUser({ role: 'admin' });
    const owner = await createUser({ role: 'user' });
    const stranger = await createUser({ role: 'user' });
    const withNid = await SellerApplication.create({
      userId: owner.id,
      businessName: 'NID Biz',
      status: 'pending',
      source: 'apply',
      nidPublicId: 'bechedaw/nid/test-doc-1',
      nidOrDocument: 'https://res.cloudinary.com/demo/raw/authenticated/v1/bechedaw/nid/test-doc-1.pdf',
    });
    const withoutNid = await SellerApplication.create({
      userId: owner.id,
      businessName: 'No NID Biz',
      status: 'rejected',
      source: 'apply',
    });

    const ownerRes = await request(app)
      .get(`/api/v1/seller-applications/${withNid.id}/nid-url`)
      .set(authHeader(owner.token));
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body.data.url).toContain('/authenticated/');
    expect(ownerRes.body.data.url).toContain('/s--');

    const adminRes = await request(app)
      .get(`/api/v1/seller-applications/${withNid.id}/nid-url`)
      .set(authHeader(admin.token));
    expect(adminRes.status).toBe(200);

    const strangerRes = await request(app)
      .get(`/api/v1/seller-applications/${withNid.id}/nid-url`)
      .set(authHeader(stranger.token));
    expect(strangerRes.status).toBe(403);

    const missing = await request(app)
      .get(`/api/v1/seller-applications/${withoutNid.id}/nid-url`)
      .set(authHeader(owner.token));
    expect(missing.status).toBe(404);

    const mine = await request(app).get('/api/v1/seller-applications/me').set(authHeader(owner.token));
    expect(mine.status).toBe(200);
    const rows = mine.body.data as Array<Record<string, unknown>>;
    expect(rows.find((r) => r._id === withNid.id)?.hasNidDocument).toBe(true);
    expect(rows.find((r) => r._id === withoutNid.id)?.hasNidDocument).toBe(false);
    const serialized = JSON.stringify(mine.body);
    expect(serialized).not.toContain('"nidPublicId"');
    expect(serialized).not.toContain('"nidOrDocument"');
    expect(serialized).not.toContain('test-doc-1');
  });
});
