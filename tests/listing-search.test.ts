import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { Category } from '../src/modules/category/category.model.js';
import { Listing } from '../src/modules/listing/listing.model.js';
import { createUser, resetDb, setupTestDb, teardownTestDb } from './helpers.js';

let sellerId: string;
let phonesId: mongoose.Types.ObjectId;
let bikesId: mongoose.Types.ObjectId;

beforeAll(setupTestDb);
afterAll(teardownTestDb);

async function seed() {
  await resetDb();
  const seller = await createUser({ role: 'seller', sellerStatus: 'approved' });
  sellerId = seller.id;
  const phones = await Category.create({ name: 'Phones' });
  const bikes = await Category.create({ name: 'Bikes' });
  phonesId = phones._id;
  bikesId = bikes._id;

  const base = { sellerId, status: 'active' as const, images: [] };
  await Listing.create([
    {
      ...base,
      title: 'iPhone 12 Pro',
      description: 'Great camera phone',
      price: 60000,
      categoryId: phonesId,
      condition: 'like-new',
      location: 'Dhaka',
      views: 50,
    },
    {
      ...base,
      title: 'Samsung Galaxy S21',
      description: 'Android phone',
      price: 35000,
      categoryId: phonesId,
      condition: 'used',
      location: 'Chattogram',
      views: 200,
    },
    {
      ...base,
      title: 'Xiaomi Redmi Note',
      description: 'Budget phone',
      price: 15000,
      categoryId: phonesId,
      condition: 'used',
      location: 'Dhaka',
      views: 10,
      isFeatured: true,
    },
    {
      ...base,
      title: 'Yamaha FZ bike',
      description: 'Motorbike in good condition',
      price: 180000,
      categoryId: bikesId,
      condition: 'used',
      location: 'Sylhet',
      views: 5,
    },
    {
      ...base,
      title: 'Pending phone',
      description: 'not live yet',
      price: 9999,
      categoryId: phonesId,
      condition: 'new',
      location: 'Dhaka',
      status: 'pending',
    },
  ]);
}

describe('public listing search', () => {
  beforeEach(seed);

  it('searches title and description, active only', async () => {
    const res = await request(app).get('/api/v1/listings?q=camera');
    expect(res.status).toBe(200);
    expect(res.body.data.map((l: { title: string }) => l.title)).toEqual(['iPhone 12 Pro']);
  });

  it('filters by category name, price range, condition, location', async () => {
    const byCategory = await request(app).get('/api/v1/listings?category=Phones&maxPrice=40000');
    const titles = byCategory.body.data.map((l: { title: string }) => l.title).sort();
    expect(titles).toEqual(['Samsung Galaxy S21', 'Xiaomi Redmi Note']);

    const byCondition = await request(app).get('/api/v1/listings?condition=used&location=Dhaka');
    expect(byCondition.body.data.map((l: { title: string }) => l.title)).toEqual([
      'Xiaomi Redmi Note',
    ]);

    const byRange = await request(app).get('/api/v1/listings?minPrice=50000&maxPrice=100000');
    expect(byRange.body.data.map((l: { title: string }) => l.title)).toEqual(['iPhone 12 Pro']);
  });

  it('sorts by price asc/desc and views', async () => {
    const asc = await request(app).get('/api/v1/listings?sort=price_asc&limit=100');
    expect(asc.body.data.map((l: { price: number }) => l.price)).toEqual([
      15000, 35000, 60000, 180000,
    ]);

    const desc = await request(app).get('/api/v1/listings?sort=price_desc&limit=100');
    expect(desc.body.data[0].price).toBe(180000);

    const views = await request(app).get('/api/v1/listings?sort=views&limit=100');
    expect(views.body.data[0].views).toBe(200);
  });

  it('paginates with meta', async () => {
    const page1 = await request(app).get('/api/v1/listings?limit=2&page=1');
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.meta).toMatchObject({ page: 1, limit: 2, total: 4, totalPages: 2 });

    const page2 = await request(app).get('/api/v1/listings?limit=2&page=2');
    expect(page2.body.data).toHaveLength(2);
    expect(page2.body.meta.page).toBe(2);
  });

  it('featured endpoint returns only featured active listings', async () => {
    const res = await request(app).get('/api/v1/listings/featured');
    expect(res.body.data.map((l: { title: string }) => l.title)).toEqual(['Xiaomi Redmi Note']);
  });
});
