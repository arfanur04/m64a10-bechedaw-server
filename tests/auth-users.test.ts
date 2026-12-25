import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';

vi.mock('../src/config/cloudinary.js', () => ({
  uploadAvatarImage: async () => ({
    secureUrl: 'https://res.cloudinary.com/test/bechedaw/avatars/test.jpg',
    publicId: 'bechedaw/avatars/test',
  }),
  uploadImage: async () => ({ secureUrl: 'https://res.cloudinary.com/test/x.jpg', publicId: 'x' }),
  uploadPrivateDocument: async () => ({
    secureUrl: 'https://res.cloudinary.com/test/raw/authenticated/v1/bechedaw/nid/doc.pdf',
    publicId: 'bechedaw/nid/doc',
  }),
  signedPrivateDocumentUrl: (id: string) => `https://res.cloudinary.com/test/raw/authenticated/s--sig--/${id}.pdf`,
  isCloudinaryConfigured: () => true,
  cloudinary: { url: () => '' },
}));
import { requireApprovedSeller, requireRole } from '../src/middlewares/role.js';
import { Category } from '../src/modules/category/category.model.js';
import { Listing } from '../src/modules/listing/listing.model.js';
import { User } from '../src/modules/user/user.model.js';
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

describe('avatar upload', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);

  it('stores only the short Cloudinary URL as profileImage', async () => {
    const user = await createUser();
    const res = await request(app)
      .post('/api/v1/users/me/avatar')
      .set(authHeader(user.token))
      .attach('avatar', png, { filename: 'face.png', contentType: 'image/png' });
    expect(res.status).toBe(200);
    expect(res.body.data.profileImage).toBe('https://res.cloudinary.com/test/bechedaw/avatars/test.jpg');
    expect(res.body.data.profileImage.length).toBeLessThan(200);
    const dbUser = await request(app).get('/api/v1/users/me').set(authHeader(user.token));
    expect(dbUser.body.data.profileImage).toContain('res.cloudinary.com');
  });

  it('rejects missing file (400) and unauthenticated calls (401)', async () => {
    const user = await createUser();
    const noFile = await request(app).post('/api/v1/users/me/avatar').set(authHeader(user.token));
    expect(noFile.status).toBe(400);
    const unauthenticated = await request(app)
      .post('/api/v1/users/me/avatar')
      .attach('avatar', png, { filename: 'face.png', contentType: 'image/png' });
    expect(unauthenticated.status).toBe(401);
  });
});

describe('password fields are never exposed', () => {
  const SENTINEL_HASH = 'sentinel-password-hash-value';
  const SENTINEL_TEXT = 'sentinel-plaintext-value';

  // Plant legacy mirrored fields directly in MongoDB, bypassing the schema.
  const plantSecrets = async (userId: string) => {
    await User.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(userId) },
      { $set: { password: SENTINEL_HASH, passwordText: SENTINEL_TEXT } },
    );
  };

  const expectClean = (res: { body: unknown }) => {
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain(SENTINEL_HASH);
    expect(serialized).not.toContain(SENTINEL_TEXT);
    expect(serialized).not.toContain('"password"');
    expect(serialized).not.toContain('"passwordText"');
  };

  it('GET /users/me never returns password fields', async () => {
    const user = await createUser();
    await plantSecrets(user.id);
    const res = await request(app).get('/api/v1/users/me').set(authHeader(user.token));
    expect(res.status).toBe(200);
    expectClean(res);
  });

  it('admin users list and ban responses never return password fields', async () => {
    const admin = await createUser({ role: 'admin' });
    const target = await createUser();
    await plantSecrets(target.id);

    const list = await request(app).get('/api/v1/admin/users').set(authHeader(admin.token));
    expect(list.status).toBe(200);
    expectClean(list);

    const banned = await request(app)
      .patch(`/api/v1/admin/users/${target.id}/ban`)
      .set(authHeader(admin.token))
      .send({ isBanned: true });
    expect(banned.status).toBe(200);
    expectClean(banned);
  });

  it('populated seller on a public listing never returns password fields', async () => {
    const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
    const cat = await Category.create({ name: 'Electronics' });
    const created = await request(app)
      .post('/api/v1/listings')
      .set(authHeader(seller.token))
      .send({
        title: 'iPhone 12',
        description: 'Lightly used iPhone 12, battery 88%',
        price: 45000,
        categoryId: cat.id,
        condition: 'used',
        location: 'Dhaka',
      });
    expect(created.status).toBe(201);
    await Listing.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(created.body.data._id as string) },
      { $set: { status: 'active' } },
    );
    await plantSecrets(seller.id);

    const res = await request(app).get(`/api/v1/listings/${created.body.data._id as string}`);
    expect(res.status).toBe(200);
    expectClean(res);
  });
});
