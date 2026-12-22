import { Category } from '../src/modules/category/category.model.js';
import { Listing } from '../src/modules/listing/listing.model.js';
import { seedDemoData, DEMO_ADMIN_EMAIL, DEMO_SELLER_EMAIL } from '../src/scripts/seed.js';
import { User } from '../src/modules/user/user.model.js';
import { resetDb, setupTestDb, teardownTestDb } from './helpers.js';

beforeAll(setupTestDb);
afterAll(teardownTestDb);
beforeEach(resetDb);

describe('seed', () => {
  it('seeds categories and 2+ pages of demo listings, sets roles, is idempotent', async () => {
    const first = await seedDemoData();
    expect(first.categories).toBeGreaterThanOrEqual(6);
    expect(await Listing.countDocuments()).toBeGreaterThanOrEqual(14);

    const admin = await User.findOne({ email: DEMO_ADMIN_EMAIL });
    expect(admin?.role).toBe('admin');
    const seller = await User.findOne({ email: DEMO_SELLER_EMAIL });
    expect(seller?.role).toBe('seller');
    expect(seller?.sellerStatus).toBe('approved');

    const second = await seedDemoData();
    expect(second.listings).toBe(0);
    expect(await Category.countDocuments()).toBe(first.categories);
  });
});
