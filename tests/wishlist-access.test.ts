import request from 'supertest';
import app from '../src/app.js';
import { Category } from '../src/modules/category/category.model.js';
import { Listing } from '../src/modules/listing/listing.model.js';
import { User } from '../src/modules/user/user.model.js';
import { createUser, resetDb, setupTestDb, teardownTestDb, authHeader } from './helpers.js';

beforeAll(setupTestDb);
afterAll(teardownTestDb);
beforeEach(resetDb);

const shipping = { name: 'Buyer', phone: '01xxx', address: 'House 1, Dhaka' };

async function seed() {
  const admin = await createUser({ role: 'admin' });
  const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
  const buyer = await createUser();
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
  });
  return { admin, seller, buyer, listing };
}

describe('admin cannot buy or use wishlist', () => {
  it('admin order creation returns 403', async () => {
    const { admin, listing } = await seed();
    const res = await request(app)
      .post('/api/v1/orders')
      .set(authHeader(admin.token))
      .send({ listingId: listing.id, shippingAddress: shipping });
    expect(res.status).toBe(403);
  });

  it('admin checkout returns 403', async () => {
    const { admin, listing } = await seed();
    const res = await request(app)
      .post('/api/v1/payments/checkout')
      .set(authHeader(admin.token))
      .send({ listingId: listing.id, shippingAddress: shipping });
    expect(res.status).toBe(403);
  });

  it('admin wishlist add and remove return 403', async () => {
    const { admin, seller, listing } = await seed();
    const add = await request(app)
      .post('/api/v1/users/wishlist')
      .set(authHeader(admin.token))
      .send({ listingId: listing.id });
    expect(add.status).toBe(403);

    const remove = await request(app)
      .delete(`/api/v1/users/wishlist/${listing.id}`)
      .set(authHeader(admin.token));
    expect(remove.status).toBe(403);

    const dbAdmin = await User.findById(admin.id);
    expect(dbAdmin?.wishlist).toHaveLength(0);
    void seller;
  });

  it('admin keeps order viewing access', async () => {
    const { admin } = await seed();
    const res = await request(app).get('/api/v1/admin/orders').set(authHeader(admin.token));
    expect(res.status).toBe(200);
  });
});

describe('buyer and seller wishlist add/remove', () => {
  it('buyer can add and remove', async () => {
    const { buyer, listing } = await seed();
    const add = await request(app)
      .post('/api/v1/users/wishlist')
      .set(authHeader(buyer.token))
      .send({ listingId: listing.id });
    expect(add.status).toBe(200);
    expect((await User.findById(buyer.id))?.wishlist.map(String)).toContain(String(listing._id));

    const remove = await request(app)
      .delete(`/api/v1/users/wishlist/${listing.id}`)
      .set(authHeader(buyer.token));
    expect(remove.status).toBe(200);
    expect((await User.findById(buyer.id))?.wishlist.map(String)).not.toContain(String(listing._id));
  });

  it('approved seller can add and remove (another seller\'s listing)', async () => {
    const { seller, listing } = await seed();
    const otherSeller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const add = await request(app)
      .post('/api/v1/users/wishlist')
      .set(authHeader(otherSeller.token))
      .send({ listingId: listing.id });
    expect(add.status).toBe(200);

    const remove = await request(app)
      .delete(`/api/v1/users/wishlist/${listing.id}`)
      .set(authHeader(otherSeller.token));
    expect(remove.status).toBe(200);
    expect((await User.findById(otherSeller.id))?.wishlist.map(String)).not.toContain(String(listing._id));
    void seller;
  });
});

describe('GET /users/wishlist', () => {
  it('returns only own items with safe fields; sold flagged, deleted hidden', async () => {
    const { buyer, seller, listing } = await seed();
    const sold = await Listing.create({
      title: 'Sold phone', description: 'secret-desc', images: ['https://cdn.example.com/sold.jpg'],
      price: 9000, categoryId: listing.categoryId, condition: 'used', location: 'Dhaka',
      sellerId: seller.id, status: 'sold',
    });
    const deleted = await Listing.create({
      title: 'Deleted phone', description: 'x', images: [], price: 1000,
      categoryId: listing.categoryId, condition: 'used', location: 'Dhaka',
      sellerId: seller.id, status: 'active', isDeleted: true,
    });
    await User.findByIdAndUpdate(buyer.id, { $set: { wishlist: [listing._id, sold._id, deleted._id] } });

    const res = await request(app).get('/api/v1/users/wishlist').set(authHeader(buyer.token));
    expect(res.status).toBe(200);
    const items = res.body.data as Array<Record<string, unknown>>;
    expect(items).toHaveLength(2);
    const active = items.find((i) => i.id === String(listing._id))!;
    expect(active.available).toBe(true);
    expect(active.title).toBe('Pixel 7');
    expect(active).not.toHaveProperty('sellerId');
    expect(active).not.toHaveProperty('description');
    const soldItem = items.find((i) => i.id === String(sold._id))!;
    expect(soldItem.status).toBe('sold');
    expect(soldItem.available).toBe(false);
    expect(soldItem.image).toBe('https://cdn.example.com/sold.jpg');
  });

  it('one user cannot see or remove another user\'s wishlist items', async () => {
    const { buyer, listing } = await seed();
    const stranger = await createUser();
    await request(app)
      .post('/api/v1/users/wishlist')
      .set(authHeader(buyer.token))
      .send({ listingId: listing.id });

    const strangerView = await request(app).get('/api/v1/users/wishlist').set(authHeader(stranger.token));
    expect(strangerView.status).toBe(200);
    expect(strangerView.body.data).toHaveLength(0);

    const strangerRemove = await request(app)
      .delete(`/api/v1/users/wishlist/${listing.id}`)
      .set(authHeader(stranger.token));
    expect(strangerRemove.status).toBe(200);
    expect((await User.findById(buyer.id))?.wishlist.map(String)).toContain(String(listing._id));
  });

  it('pending seller can view and remove (but stays out of seller dashboard)', async () => {
    const { listing } = await seed();
    const pendingSeller = await createUser({ role: 'seller', sellerStatus: 'pending' });
    const add = await request(app)
      .post('/api/v1/users/wishlist')
      .set(authHeader(pendingSeller.token))
      .send({ listingId: listing.id });
    expect(add.status).toBe(200);

    const view = await request(app).get('/api/v1/users/wishlist').set(authHeader(pendingSeller.token));
    expect(view.status).toBe(200);
    expect((view.body.data as Array<{ id: string }>).map((i) => i.id)).toContain(String(listing._id));

    const remove = await request(app)
      .delete(`/api/v1/users/wishlist/${listing.id}`)
      .set(authHeader(pendingSeller.token));
    expect(remove.status).toBe(200);
    const after = await request(app).get('/api/v1/users/wishlist').set(authHeader(pendingSeller.token));
    expect(after.body.data).toHaveLength(0);
  });

  it('admin GET wishlist returns 403', async () => {
    const { admin } = await seed();
    const res = await request(app).get('/api/v1/users/wishlist').set(authHeader(admin.token));
    expect(res.status).toBe(403);
  });
});
