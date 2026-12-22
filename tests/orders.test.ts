import request from 'supertest';
import app from '../src/app.js';
import { Category } from '../src/modules/category/category.model.js';
import { Listing } from '../src/modules/listing/listing.model.js';
import { Order } from '../src/modules/order/order.model.js';
import { createUser, resetDb, setupTestDb, teardownTestDb, authHeader } from './helpers.js';

beforeAll(setupTestDb);
afterAll(teardownTestDb);
beforeEach(resetDb);

async function makeActiveListing(sellerId: string) {
  const cat = await Category.create({ name: 'Phones' });
  const listing = await Listing.create({
    title: 'Pixel 7',
    description: 'Good condition',
    images: [],
    price: 30000,
    categoryId: cat._id,
    condition: 'used',
    location: 'Dhaka',
    sellerId,
    status: 'active',
  });
  return listing;
}

const shipping = { name: 'Buyer', phone: '01xxx', address: 'House 1, Dhaka' };

describe('orders', () => {
  it('cannot buy own listing (400)', async () => {
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const listing = await makeActiveListing(seller.id);
    const res = await request(app)
      .post('/api/v1/orders')
      .set(authHeader(seller.token))
      .send({ listingId: listing.id, shippingAddress: shipping });
    expect(res.status).toBe(400);
  });

  it('reserves listing: second buyer gets 409, cancel releases', async () => {
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const buyer1 = await createUser();
    const buyer2 = await createUser();
    const listing = await makeActiveListing(seller.id);

    const first = await request(app)
      .post('/api/v1/orders')
      .set(authHeader(buyer1.token))
      .send({ listingId: listing.id, shippingAddress: shipping });
    expect(first.status).toBe(201);
    expect(first.body.data.amount).toBe(30000);

    const second = await request(app)
      .post('/api/v1/orders')
      .set(authHeader(buyer2.token))
      .send({ listingId: listing.id, shippingAddress: shipping });
    expect(second.status).toBe(409);

    const cancelled = await request(app)
      .post(`/api/v1/orders/${first.body.data._id}/cancel`)
      .set(authHeader(buyer1.token));
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('cancelled');

    const afterRelease = await request(app)
      .post('/api/v1/orders')
      .set(authHeader(buyer2.token))
      .send({ listingId: listing.id, shippingAddress: shipping });
    expect(afterRelease.status).toBe(201);
  });

  it('client-sent price is ignored (amount comes from DB listing)', async () => {
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const buyer = await createUser();
    const listing = await makeActiveListing(seller.id);
    const res = await request(app)
      .post('/api/v1/orders')
      .set(authHeader(buyer.token))
      .send({ listingId: listing.id, shippingAddress: shipping, amount: 1, price: 1 });
    expect(res.status).toBe(201);
    expect(res.body.data.amount).toBe(30000);
  });

  it('ship only from confirmed; deliver only after shipped; ownership enforced', async () => {
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const buyer = await createUser();
    const stranger = await createUser();
    const listing = await makeActiveListing(seller.id);

    const created = await request(app)
      .post('/api/v1/orders')
      .set(authHeader(buyer.token))
      .send({ listingId: listing.id, shippingAddress: shipping });
    const orderId = created.body.data._id as string;

    const strangerView = await request(app)
      .get(`/api/v1/orders/${orderId}`)
      .set(authHeader(stranger.token));
    expect(strangerView.status).toBe(403);

    // pending cannot ship or deliver
    expect(
      (await request(app).post(`/api/v1/orders/${orderId}/ship`).set(authHeader(seller.token)))
        .status,
    ).toBe(400);
    expect(
      (await request(app).post(`/api/v1/orders/${orderId}/deliver`).set(authHeader(buyer.token)))
        .status,
    ).toBe(400);

    await Order.findByIdAndUpdate(orderId, { status: 'confirmed', paymentStatus: 'paid' });

    const shipped = await request(app)
      .post(`/api/v1/orders/${orderId}/ship`)
      .set(authHeader(seller.token));
    expect(shipped.status).toBe(200);
    expect(shipped.body.data.status).toBe('shipped');

    const delivered = await request(app)
      .post(`/api/v1/orders/${orderId}/deliver`)
      .set(authHeader(buyer.token));
    expect(delivered.status).toBe(200);
    expect(delivered.body.data.status).toBe('delivered');
  });

  it('price change blocked while an order is in progress', async () => {
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const buyer = await createUser();
    const listing = await makeActiveListing(seller.id);
    await request(app)
      .post('/api/v1/orders')
      .set(authHeader(buyer.token))
      .send({ listingId: listing.id, shippingAddress: shipping });

    const res = await request(app)
      .patch(`/api/v1/listings/${listing.id}`)
      .set(authHeader(seller.token))
      .send({ price: 31000 });
    expect(res.status).toBe(400);
  });
});
