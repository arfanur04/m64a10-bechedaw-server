import request from 'supertest';
import app from '../src/app.js';
import { Category } from '../src/modules/category/category.model.js';
import { createUser, resetDb, setupTestDb, teardownTestDb, authHeader } from './helpers.js';

beforeAll(setupTestDb);
afterAll(teardownTestDb);
beforeEach(resetDb);

describe('categories', () => {
  it('public list returns only active categories', async () => {
    await Category.create({ name: 'Phones', isActive: true });
    await Category.create({ name: 'Hidden', isActive: false });
    const res = await request(app).get('/api/v1/categories');
    expect(res.status).toBe(200);
    expect(res.body.data.map((c: { name: string }) => c.name)).toEqual(['Phones']);
  });

  it('non-admin cannot create (403), admin can (201)', async () => {
    const buyer = await createUser({ role: 'user' });
    const forbidden = await request(app)
      .post('/api/v1/categories')
      .set(authHeader(buyer.token))
      .send({ name: 'Bikes' });
    expect(forbidden.status).toBe(403);

    const admin = await createUser({ role: 'admin' });
    const created = await request(app)
      .post('/api/v1/categories')
      .set(authHeader(admin.token))
      .send({ name: 'Bikes', description: 'Bicycles and motorbikes' });
    expect(created.status).toBe(201);
    expect(created.body.data.name).toBe('Bikes');
  });

  it('duplicate name returns 409', async () => {
    const admin = await createUser({ role: 'admin' });
    await request(app)
      .post('/api/v1/categories')
      .set(authHeader(admin.token))
      .send({ name: 'Cars' });
    const dup = await request(app)
      .post('/api/v1/categories')
      .set(authHeader(admin.token))
      .send({ name: 'Cars' });
    expect(dup.status).toBe(409);
  });

  it('get unknown category returns 404', async () => {
    const res = await request(app).get('/api/v1/categories/64b64c2f4f1a2b3c4d5e6f70');
    expect(res.status).toBe(404);
  });
});
