import request from 'supertest';
import app from '../src/app.js';
import { Category } from '../src/modules/category/category.model.js';
import { Listing } from '../src/modules/listing/listing.model.js';
import { createUser, resetDb, setupTestDb, teardownTestDb, authHeader } from './helpers.js';

let categoryId: string;

beforeAll(async () => {
  await setupTestDb();
  const cat = await Category.create({ name: 'Electronics' });
  categoryId = cat.id;
});
afterAll(teardownTestDb);
beforeEach(async () => {
  await resetDb();
  const cat = await Category.create({ name: 'Electronics' });
  categoryId = cat.id;
});

const payload = () => ({
  title: 'iPhone 12',
  description: 'Lightly used iPhone 12, battery 88%',
  price: 45000,
  categoryId,
  condition: 'used',
  location: 'Dhaka',
});

describe('listings CRUD + guards', () => {
  it('pending seller is blocked from creating (403)', async () => {
    const pending = await createUser({ role: 'seller', sellerStatus: 'pending' });
    const res = await request(app)
      .post('/api/v1/listings')
      .set(authHeader(pending.token))
      .send(payload());
    expect(res.status).toBe(403);
  });

  it('buyer is blocked from creating (403)', async () => {
    const buyer = await createUser({ role: 'user' });
    const res = await request(app)
      .post('/api/v1/listings')
      .set(authHeader(buyer.token))
      .send(payload());
    expect(res.status).toBe(403);
  });

  it('approved seller creates a pending listing; client status ignored', async () => {
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const res = await request(app)
      .post('/api/v1/listings')
      .set(authHeader(seller.token))
      .send({ ...payload(), status: 'active', sellerId: 'someone-else', views: 999 });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('pending');
    expect(res.body.data.sellerId).toBe(seller.id);
    expect(res.body.data.views).toBe(0);
  });

  it('public list shows only active; detail increments views', async () => {
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const created = await request(app)
      .post('/api/v1/listings')
      .set(authHeader(seller.token))
      .send(payload());
    const id = created.body.data._id as string;

    let list = await request(app).get('/api/v1/listings');
    expect(list.body.data).toHaveLength(0);

    await Listing.findByIdAndUpdate(id, { status: 'active' });

    list = await request(app).get('/api/v1/listings');
    expect(list.body.data).toHaveLength(1);

    const first = await request(app).get(`/api/v1/listings/${id}`);
    expect(first.body.data.views).toBe(1);
    const second = await request(app).get(`/api/v1/listings/${id}`);
    expect(second.body.data.views).toBe(2);
  });

  it('only the owner can update/delete (ownership)', async () => {
    const owner = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const other = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const created = await request(app)
      .post('/api/v1/listings')
      .set(authHeader(owner.token))
      .send(payload());
    const id = created.body.data._id as string;

    const upd = await request(app)
      .patch(`/api/v1/listings/${id}`)
      .set(authHeader(other.token))
      .send({ price: 1 });
    expect(upd.status).toBe(403);

    const del = await request(app).delete(`/api/v1/listings/${id}`).set(authHeader(other.token));
    expect(del.status).toBe(403);

    const ownDel = await request(app).delete(`/api/v1/listings/${id}`).set(authHeader(owner.token));
    expect(ownDel.status).toBe(200);
    const gone = await Listing.findById(id);
    expect(gone?.isDeleted).toBe(true);
  });

  it('category delete is blocked when listings exist', async () => {
    const admin = await createUser({ role: 'admin' });
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    await request(app).post('/api/v1/listings').set(authHeader(seller.token)).send(payload());
    const res = await request(app)
      .delete(`/api/v1/categories/${categoryId}`)
      .set(authHeader(admin.token));
    expect(res.status).toBe(400);
  });
});
