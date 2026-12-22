import request from 'supertest';
import app from '../src/app.js';
import { Category } from '../src/modules/category/category.model.js';
import { Listing } from '../src/modules/listing/listing.model.js';
import { setGeminiClientForTesting } from '../src/modules/assistant/assistant.service.js';
import { createUser, resetDb, setupTestDb, teardownTestDb } from './helpers.js';

let lastContents = '';

beforeAll(async () => {
  await setupTestDb();
  setGeminiClientForTesting({
    models: {
      generateContent: async (params: { contents: string }) => {
        lastContents = params.contents;
        if (params.contents.includes('"id"')) return { text: 'I found an iPhone for you!' };
        return { text: 'No listings match your search.' };
      },
    },
  });
});
afterAll(async () => {
  setGeminiClientForTesting(null);
  await teardownTestDb();
});
beforeEach(resetDb);

async function seedListings() {
  const seller = await createUser({
    role: 'seller',
    sellerStatus: 'approved',
    phone: 'SECRET-PHONE',
  });
  const cat = await Category.create({ name: 'Phones' });
  const active = await Listing.create({
    title: 'iPhone 12',
    description: 'Nice phone',
    images: [],
    price: 45000,
    categoryId: cat._id,
    condition: 'used',
    location: 'Dhaka',
    sellerId: seller.id,
    status: 'active',
  });
  await Listing.create({
    title: 'iPhone pending secret',
    description: 'not live',
    images: [],
    price: 100,
    categoryId: cat._id,
    condition: 'used',
    location: 'Dhaka',
    sellerId: seller.id,
    status: 'pending',
  });
  return { active };
}

describe('AI assistant', () => {
  it('recommends only active listings and sends Gemini safe fields only', async () => {
    const { active } = await seedListings();
    const res = await request(app)
      .post('/api/v1/assistant/chat')
      .send({ message: 'I am looking for a used iPhone under 50000 in Dhaka' });
    expect(res.status).toBe(200);
    expect(res.body.data.reply).toContain('iPhone');
    expect(res.body.data.listingIds).toEqual([active.id]);
    // Safe fields only: no seller contact/id, no pending listing leak.
    expect(lastContents).toContain('iPhone 12');
    expect(lastContents).not.toContain('SECRET-PHONE');
    expect(lastContents).not.toContain('pending secret');
  });

  it('says no match when nothing fits', async () => {
    await seedListings();
    const res = await request(app)
      .post('/api/v1/assistant/chat')
      .send({ message: 'looking for a helicopter xylophone' });
    expect(res.status).toBe(200);
    expect(res.body.data.listingIds).toEqual([]);
    expect(res.body.data.reply.toLowerCase()).toContain('no listings match');
  });

  it('falls back to a friendly reply when Gemini errors', async () => {
    const { active } = await seedListings();
    setGeminiClientForTesting({
      models: {
        generateContent: async () => {
          throw new Error('API down');
        },
      },
    });
    const res = await request(app)
      .post('/api/v1/assistant/chat')
      .send({ message: 'looking for iPhone' });
    expect(res.status).toBe(200);
    expect(res.body.data.listingIds).toEqual([active.id]);
    expect(res.body.data.reply).toContain('iPhone 12');
  });

  it('rejects empty message', async () => {
    const res = await request(app).post('/api/v1/assistant/chat').send({ message: '' });
    expect(res.status).toBe(400);
  });
});
