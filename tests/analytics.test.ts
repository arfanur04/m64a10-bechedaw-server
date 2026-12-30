import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { Category } from '../src/modules/category/category.model.js';
import { Listing } from '../src/modules/listing/listing.model.js';
import { Order } from '../src/modules/order/order.model.js';
import { SellerApplication } from '../src/modules/sellerApplication/sellerApplication.model.js';
import { User } from '../src/modules/user/user.model.js';
import { createUser, resetDb, setupTestDb, teardownTestDb, authHeader } from './helpers.js';

beforeAll(setupTestDb);
afterAll(teardownTestDb);
beforeEach(resetDb);

async function seed() {
  const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
  const otherSeller = await createUser({ role: 'seller', sellerStatus: 'approved' });
  const buyer = await createUser();
  const admin = await createUser({ role: 'admin' });
  const cat = await Category.create({ name: 'Phones' });

  const listing = await Listing.create({
    title: 'Pixel 7',
    description: 'x',
    images: [],
    price: 30000,
    categoryId: cat._id,
    condition: 'used',
    location: 'Dhaka',
    sellerId: seller.id,
    status: 'active',
    views: 42,
  });
  const thisMonth = new Date();
  thisMonth.setDate(1);

  await Order.create([
    {
      buyerId: buyer.id,
      sellerId: seller.id,
      listingId: listing._id,
      listingSnapshot: { title: 'Pixel 7', price: 30000 },
      amount: 30000,
      status: 'delivered',
      paymentStatus: 'paid',
      shippingAddress: 'Dhaka',
      statusHistory: [],
      createdAt: thisMonth,
    },
    {
      buyerId: buyer.id,
      sellerId: otherSeller.id,
      listingId: new mongoose.Types.ObjectId(),
      listingSnapshot: { title: 'Other', price: 5000 },
      amount: 5000,
      status: 'pending',
      paymentStatus: 'unpaid',
      shippingAddress: 'Dhaka',
      statusHistory: [],
      createdAt: thisMonth,
    },
  ]);

  await SellerApplication.create({
    userId: seller.id,
    businessName: 'Shop',
    status: 'approved',
    reviewedBy: admin.id,
    reviewedAt: thisMonth,
  });

  return {
    seller,
    buyer,
    admin,
    cat,
    monthKey: `${thisMonth.getFullYear()}-${String(thisMonth.getMonth() + 1).padStart(2, '0')}`,
  };
}

describe('analytics', () => {
  it('buyer analytics only counts own orders', async () => {
    const { buyer, monthKey } = await seed();
    const res = await request(app).get('/api/v1/analytics/buyer').set(authHeader(buyer.token));
    expect(res.status).toBe(200);
    expect(res.body.data.totalSpent).toBe(30000);
    const monthly = res.body.data.monthlyOrders as { month: string; count: number }[];
    expect(monthly.find((m) => m.month === monthKey)?.count).toBe(2);
  });

  it('seller revenue excludes other sellers; pending seller blocked', async () => {
    const { seller } = await seed();
    const res = await request(app).get('/api/v1/analytics/seller').set(authHeader(seller.token));
    expect(res.status).toBe(200);
    expect(res.body.data.totalRevenue).toBe(30000);
    expect(res.body.data.totalSales).toBe(1);
    expect(res.body.data.totalViews).toBe(42);

    const pending = await createUser({ role: 'seller', sellerStatus: 'pending' });
    const blocked = await request(app)
      .get('/api/v1/analytics/seller')
      .set(authHeader(pending.token));
    expect(blocked.status).toBe(403);
  });

  it('admin analytics aggregates platform-wide', async () => {
    const { admin, monthKey } = await seed();
    const res = await request(app).get('/api/v1/analytics/admin').set(authHeader(admin.token));
    expect(res.status).toBe(200);
    expect(res.body.data.totalRevenue).toBe(30000);
    expect(res.body.data.totalUsers).toBeGreaterThanOrEqual(4);
    expect(
      res.body.data.monthlyRevenue.find((m: { month: string }) => m.month === monthKey)?.revenue,
    ).toBe(30000);
    expect(
      res.body.data.applicationsByStatus.find((a: { status: string }) => a.status === 'approved')
        ?.count,
    ).toBe(1);
    expect(res.body.data.popularCategories[0].category).toBe('Phones');
  });

  it('seller topListings can be filtered to active only, most viewed first', async () => {
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const cat = await Category.create({ name: 'Phones' });
    const mk = (title: string, views: number, status: 'pending' | 'active' | 'rejected' | 'sold') =>
      Listing.create({
        title, description: 'x', images: [], price: 100, categoryId: cat._id,
        condition: 'used', location: 'Dhaka', sellerId: seller.id, status, views,
      });
    await mk('Pending Viral', 999, 'pending');
    await mk('Active Popular', 50, 'active');
    await mk('Active Quiet', 5, 'active');

    const all = await request(app).get('/api/v1/analytics/seller').set(authHeader(seller.token));
    expect(all.status).toBe(200);
    expect(all.body.data.topListings[0].title).toBe('Pending Viral');

    const active = await request(app)
      .get('/api/v1/analytics/seller?topStatus=active')
      .set(authHeader(seller.token));
    expect(active.status).toBe(200);
    const titles = (active.body.data.topListings as Array<{ title: string; status: string }>).map((l) => l.title);
    expect(titles).toEqual(['Active Popular', 'Active Quiet']);
  });

  it('seller analytics includes ordersByStatus (all received orders)', async () => {
    const { seller } = await seed();
    const res = await request(app).get('/api/v1/analytics/seller').set(authHeader(seller.token));
    expect(res.status).toBe(200);
    const byStatus = res.body.data.ordersByStatus as Array<{ status: string; count: number }>;
    expect(byStatus.find((r) => r.status === 'delivered')?.count).toBe(1);
    // The other seller's pending order must not leak in.
    expect(byStatus.find((r) => r.status === 'pending')).toBeUndefined();
  });

  it('buyer wishlistCount excludes soft-deleted listings', async () => {
    const { buyer, seller, cat } = await seed();
    const live = await Listing.create({
      title: 'Live', description: 'x', images: [], price: 100, categoryId: cat._id,
      condition: 'used', location: 'Dhaka', sellerId: seller.id, status: 'active',
    });
    const deleted = await Listing.create({
      title: 'Gone', description: 'x', images: [], price: 100, categoryId: cat._id,
      condition: 'used', location: 'Dhaka', sellerId: seller.id, status: 'active', isDeleted: true,
    });
    await User.findByIdAndUpdate(buyer.id, { $set: { wishlist: [live._id, deleted._id] } });
    const res = await request(app).get('/api/v1/analytics/buyer').set(authHeader(buyer.token));
    expect(res.status).toBe(200);
    expect(res.body.data.wishlistCount).toBe(1);
  });

  it('buyer cannot access admin analytics', async () => {
    const { buyer } = await seed();
    const res = await request(app).get('/api/v1/analytics/admin').set(authHeader(buyer.token));
    expect(res.status).toBe(403);
  });
});
