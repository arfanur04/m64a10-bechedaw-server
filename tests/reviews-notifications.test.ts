import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { Listing } from '../src/modules/listing/listing.model.js';
import { Notification } from '../src/modules/notification/notification.model.js';
import { Order } from '../src/modules/order/order.model.js';
import { createUser, resetDb, setupTestDb, teardownTestDb, authHeader } from './helpers.js';

beforeAll(setupTestDb);
afterAll(teardownTestDb);
beforeEach(resetDb);

async function deliveredOrder() {
  const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
  const buyer = await createUser();
  const order = await Order.create({
    buyerId: buyer.id,
    sellerId: seller.id,
    listingId: new mongoose.Types.ObjectId(),
    listingSnapshot: { title: 'Pixel 7', price: 30000 },
    amount: 30000,
    status: 'delivered',
    paymentStatus: 'paid',
    shippingAddress: 'Dhaka',
    refundRequested: false,
    statusHistory: [{ status: 'delivered', changedAt: new Date() }],
  });
  return { seller, buyer, order };
}

describe('reviews', () => {
  it('buyer reviews a delivered order once; duplicate returns 409', async () => {
    const { buyer, order } = await deliveredOrder();
    const first = await request(app)
      .post('/api/v1/reviews')
      .set(authHeader(buyer.token))
      .send({ orderId: order.id, rating: 5, comment: 'Great seller!' });
    expect(first.status).toBe(201);
    expect(first.body.data.rating).toBe(5);

    const dup = await request(app)
      .post('/api/v1/reviews')
      .set(authHeader(buyer.token))
      .send({ orderId: order.id, rating: 4 });
    expect(dup.status).toBe(409);
  });

  it('non-delivered order cannot be reviewed (400); non-buyer 403', async () => {
    const { seller, buyer, order } = await deliveredOrder();
    await Order.findByIdAndUpdate(order.id, { status: 'shipped' });
    const res = await request(app)
      .post('/api/v1/reviews')
      .set(authHeader(buyer.token))
      .send({ orderId: order.id, rating: 5 });
    expect(res.status).toBe(400);

    const stranger = await createUser();
    await Order.findByIdAndUpdate(order.id, { status: 'delivered' });
    const forbidden = await request(app)
      .post('/api/v1/reviews')
      .set(authHeader(stranger.token))
      .send({ orderId: order.id, rating: 5 });
    expect(forbidden.status).toBe(403);
    void seller;
  });

  it('rating outside 1-5 is rejected', async () => {
    const { buyer, order } = await deliveredOrder();
    const res = await request(app)
      .post('/api/v1/reviews')
      .set(authHeader(buyer.token))
      .send({ orderId: order.id, rating: 9 });
    expect(res.status).toBe(400);
  });

  it('testimonials returns recent positive reviews publicly', async () => {
    const { buyer, order } = await deliveredOrder();
    await request(app)
      .post('/api/v1/reviews')
      .set(authHeader(buyer.token))
      .send({ orderId: order.id, rating: 5, comment: 'Excellent experience' });
    const res = await request(app).get('/api/v1/reviews/testimonials');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].comment).toBe('Excellent experience');
  });
});

describe('notifications', () => {
  it('review notifies seller; owner can list and mark read; others cannot', async () => {
    const { seller, buyer, order } = await deliveredOrder();
    await request(app)
      .post('/api/v1/reviews')
      .set(authHeader(buyer.token))
      .send({ orderId: order.id, rating: 4 });

    const sellerNotifs = await Notification.find({ userId: seller.id, type: 'review' });
    expect(sellerNotifs).toHaveLength(1);
    const nid = String(sellerNotifs[0]!._id);

    const list = await request(app).get('/api/v1/notifications').set(authHeader(seller.token));
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);

    const count = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set(authHeader(seller.token));
    expect(count.body.data.count).toBe(1);

    const strangerMark = await request(app)
      .patch(`/api/v1/notifications/${nid}/read`)
      .set(authHeader(buyer.token));
    expect(strangerMark.status).toBe(404);

    const marked = await request(app)
      .patch(`/api/v1/notifications/${nid}/read`)
      .set(authHeader(seller.token));
    expect(marked.status).toBe(200);
    expect(marked.body.data.isRead).toBe(true);
  });
});

describe('GET /reviews/mine', () => {
  it('returns only the caller\'s reviews with populated listing title', async () => {
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const buyer = await createUser();
    const stranger = await createUser();
    const listing = await Listing.create({
      title: 'Pixel 7', description: 'x', images: [], price: 30000,
      categoryId: new mongoose.Types.ObjectId(), condition: 'used', location: 'Dhaka',
      sellerId: seller.id, status: 'active',
    });
    const order = await Order.create({
      buyerId: buyer.id,
      sellerId: seller.id,
      listingId: listing._id,
      listingSnapshot: { title: 'Pixel 7', price: 30000 },
      amount: 30000,
      status: 'delivered',
      paymentStatus: 'paid',
      shippingAddress: 'Dhaka',
      refundRequested: false,
      statusHistory: [{ status: 'delivered', changedAt: new Date() }],
    });
    const created = await request(app)
      .post('/api/v1/reviews')
      .set(authHeader(buyer.token))
      .send({ orderId: order.id, rating: 5, comment: 'Great' });
    expect(created.status).toBe(201);

    const mine = await request(app).get('/api/v1/reviews/mine').set(authHeader(buyer.token));
    expect(mine.status).toBe(200);
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.data[0].listingId.title).toBe('Pixel 7');

    const strangers = await request(app).get('/api/v1/reviews/mine').set(authHeader(stranger.token));
    expect(strangers.body.data).toHaveLength(0);
  });
});
