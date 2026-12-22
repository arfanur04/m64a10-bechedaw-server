import request from 'supertest';
import app from '../src/app.js';
import { requireApprovedSeller, requireRole } from '../src/middlewares/role.js';
import { createUser, resetDb, setupTestDb, teardownTestDb, authHeader } from './helpers.js';

beforeAll(setupTestDb);
afterAll(teardownTestDb);
beforeEach(resetDb);

describe('auth middleware', () => {
  it('rejects missing token with 401', async () => {
    const res = await request(app).get('/api/v1/users/me');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('rejects garbage token with 401', async () => {
    const res = await request(app).get('/api/v1/users/me').set(authHeader('not-a-jwt'));
    expect(res.status).toBe(401);
  });

  it('loads user from DB for a valid token', async () => {
    const user = await createUser({ name: 'Ayesha' });
    const res = await request(app).get('/api/v1/users/me').set(authHeader(user.token));
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe('Ayesha');
    expect(res.body.data.role).toBe('user');
  });

  it('banned user gets 403 even with valid token', async () => {
    const user = await createUser({ isBanned: true });
    const res = await request(app).get('/api/v1/users/me').set(authHeader(user.token));
    expect(res.status).toBe(403);
  });
});

describe('role guards', () => {
  const run = (mw: typeof requireApprovedSeller, user: unknown) =>
    new Promise<number>((resolve) => {
      const req = { user } as never;
      const res = {} as never;
      mw(req, res, ((err?: { statusCode?: number }) => resolve(err?.statusCode ?? 200)) as never);
    });

  it('pending seller is blocked by requireApprovedSeller', async () => {
    expect(await run(requireApprovedSeller, { role: 'seller', sellerStatus: 'pending' })).toBe(403);
    expect(await run(requireApprovedSeller, { role: 'seller', sellerStatus: 'approved' })).toBe(
      200,
    );
    expect(await run(requireApprovedSeller, { role: 'user', sellerStatus: 'none' })).toBe(403);
  });

  it('requireRole rejects wrong role', async () => {
    const mw = requireRole('admin');
    expect(await run(mw as typeof requireApprovedSeller, { role: 'user' })).toBe(403);
    expect(await run(mw as typeof requireApprovedSeller, { role: 'admin' })).toBe(200);
  });
});

describe('users + onboarding', () => {
  it('onboarding sets seller+pending and can never set admin', async () => {
    const user = await createUser({ role: 'user' });
    const res = await request(app)
      .post('/api/v1/users/onboarding')
      .set(authHeader(user.token))
      .send({ businessName: 'Ayesha Electronics', role: 'admin', sellerStatus: 'approved' });
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('seller');
    expect(res.body.data.sellerStatus).toBe('pending');
  });

  it('profile update strips role/sellerStatus/isBanned', async () => {
    const user = await createUser({ role: 'user' });
    const res = await request(app)
      .patch('/api/v1/users/me')
      .set(authHeader(user.token))
      .send({ name: 'New Name', role: 'admin', isBanned: false, sellerStatus: 'approved' });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe('New Name');
    expect(res.body.data.role).toBe('user');
    expect(res.body.data.sellerStatus).toBe('none');
  });
});
