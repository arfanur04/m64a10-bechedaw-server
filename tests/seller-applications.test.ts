import request from 'supertest';
import app from '../src/app.js';
import { User } from '../src/modules/user/user.model.js';
import { createUser, resetDb, setupTestDb, teardownTestDb, authHeader } from './helpers.js';

beforeAll(setupTestDb);
afterAll(teardownTestDb);
beforeEach(resetDb);

describe('seller applications', () => {
  it('applying makes the user a pending seller', async () => {
    const user = await createUser({ role: 'user' });
    const res = await request(app)
      .post('/api/v1/seller-applications')
      .set(authHeader(user.token))
      .send({ businessName: 'Rahim Traders', businessDescription: 'Used electronics' });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('pending');

    const dbUser = await User.findById(user.id);
    expect(dbUser?.role).toBe('seller');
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
