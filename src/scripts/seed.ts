import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../config/db.js';
import { env } from '../config/env.js';
import { Category } from '../modules/category/category.model.js';
import { Listing } from '../modules/listing/listing.model.js';
import { User } from '../modules/user/user.model.js';

export const DEMO_ADMIN_EMAIL = env.ADMIN_EMAIL;
export const DEMO_SELLER_EMAIL = 'seller@bechedaw.com';
export const DEMO_BUYER_EMAIL = 'buyer@bechedaw.com';

const CATEGORIES = [
  {
    name: 'Phones',
    description: 'Smartphones and feature phones',
    image: 'https://placehold.co/800x600?text=Phones',
  },
  {
    name: 'Laptops & Computers',
    description: 'Laptops, desktops and accessories',
    image: 'https://placehold.co/800x600?text=Laptops',
  },
  {
    name: 'Bikes',
    description: 'Bicycles and motorbikes',
    image: 'https://placehold.co/800x600?text=Bikes',
  },
  {
    name: 'Furniture',
    description: 'Home and office furniture',
    image: 'https://placehold.co/800x600?text=Furniture',
  },
  {
    name: 'Fashion',
    description: 'Clothing, shoes and accessories',
    image: 'https://placehold.co/800x600?text=Fashion',
  },
  {
    name: 'Home Appliances',
    description: 'Kitchen and household appliances',
    image: 'https://placehold.co/800x600?text=Appliances',
  },
  {
    name: 'Books',
    description: 'Books and educational materials',
    image: 'https://placehold.co/800x600?text=Books',
  },
  {
    name: 'Watches',
    description: 'Wrist watches and smart watches',
    image: 'https://placehold.co/800x600?text=Watches',
  },
];

interface SeedListing {
  title: string;
  description: string;
  price: number;
  category: string;
  condition: 'new' | 'like-new' | 'used' | 'refurbished';
  location: string;
  status: 'active' | 'pending';
  isFeatured?: boolean;
  views: number;
}

const LISTINGS: SeedListing[] = [
  {
    title: 'iPhone 12 Pro — 128GB, Pacific Blue',
    description: 'Battery health 89%, always used with case and glass. Box and cable included.',
    price: 58500,
    category: 'Phones',
    condition: 'like-new',
    location: 'Dhaka',
    status: 'active',
    isFeatured: true,
    views: 320,
  },
  {
    title: 'Samsung Galaxy S21 FE',
    description: 'Minor scratches on frame, screen perfect. 256GB storage.',
    price: 34000,
    category: 'Phones',
    condition: 'used',
    location: 'Chattogram',
    status: 'active',
    views: 210,
  },
  {
    title: 'Xiaomi Redmi Note 11',
    description: 'Budget friendly, great battery life. Bought 1 year ago.',
    price: 14500,
    category: 'Phones',
    condition: 'used',
    location: 'Dhaka',
    status: 'active',
    views: 98,
  },
  {
    title: 'MacBook Air M1 (2020)',
    description: '8GB RAM, 256GB SSD. Cycle count 112. Ideal for students.',
    price: 72000,
    category: 'Laptops & Computers',
    condition: 'used',
    location: 'Dhaka',
    status: 'active',
    isFeatured: true,
    views: 450,
  },
  {
    title: 'HP Pavilion Gaming Laptop',
    description: 'Ryzen 5, GTX 1650, 16GB RAM. Runs all esports titles smoothly.',
    price: 54000,
    category: 'Laptops & Computers',
    condition: 'refurbished',
    location: 'Sylhet',
    status: 'active',
    views: 180,
  },
  {
    title: 'Dell Latitude 7490 Business Laptop',
    description: 'Refurbished office laptop, freshly serviced with warranty.',
    price: 38000,
    category: 'Laptops & Computers',
    condition: 'refurbished',
    location: 'Khulna',
    status: 'active',
    views: 76,
  },
  {
    title: 'Yamaha FZ-S V2 Motorbike',
    description: '2021 model, 18,000 km run. All papers up to date.',
    price: 185000,
    category: 'Bikes',
    condition: 'used',
    location: 'Dhaka',
    status: 'active',
    views: 265,
  },
  {
    title: 'Hero Phoenix Bicycle',
    description: '21-gear mountain bike, recently tuned up.',
    price: 9500,
    category: 'Bikes',
    condition: 'used',
    location: 'Rajshahi',
    status: 'active',
    views: 54,
  },
  {
    title: 'Solid Teak Wood Dining Table (6-seater)',
    description: 'Handcrafted teak dining set with cushioned chairs.',
    price: 42000,
    category: 'Furniture',
    condition: 'like-new',
    location: 'Chattogram',
    status: 'active',
    views: 88,
  },
  {
    title: 'Office Chair — Ergonomic Mesh',
    description: 'Adjustable lumbar support, barely used.',
    price: 6500,
    category: 'Furniture',
    condition: 'like-new',
    location: 'Dhaka',
    status: 'active',
    views: 41,
  },
  {
    title: 'Men’s Leather Jacket (L)',
    description: 'Genuine leather, worn only twice.',
    price: 5500,
    category: 'Fashion',
    condition: 'like-new',
    location: 'Dhaka',
    status: 'active',
    views: 67,
  },
  {
    title: 'Samsung Double Door Refrigerator 320L',
    description: 'Inverter fridge, cooling perfect, selling due to relocation.',
    price: 48000,
    category: 'Home Appliances',
    condition: 'used',
    location: 'Sylhet',
    status: 'active',
    views: 129,
  },
  {
    title: 'Japanese Rice Cooker 2.8L',
    description: 'Like new, used for 3 months only.',
    price: 3800,
    category: 'Home Appliances',
    condition: 'like-new',
    location: 'Dhaka',
    status: 'active',
    views: 33,
  },
  {
    title: 'Complete HSC Physics + Chemistry Book Set',
    description: 'All chapters highlighted, great for HSC candidates.',
    price: 1200,
    category: 'Books',
    condition: 'used',
    location: 'Khulna',
    status: 'active',
    views: 150,
  },
  {
    title: 'Apple Watch Series 7 (45mm)',
    description: 'GPS model with sport loop. Battery 100%.',
    price: 26500,
    category: 'Watches',
    condition: 'used',
    location: 'Dhaka',
    status: 'active',
    isFeatured: true,
    views: 290,
  },
  {
    title: 'Fossil Chronograph Watch',
    description: 'Classic brown leather strap, gift box included.',
    price: 7800,
    category: 'Watches',
    condition: 'new',
    location: 'Chattogram',
    status: 'active',
    views: 47,
  },
  {
    title: 'Google Pixel 6 — pending review demo',
    description: 'This listing demonstrates the pending state before admin approval.',
    price: 32000,
    category: 'Phones',
    condition: 'used',
    location: 'Dhaka',
    status: 'pending',
    views: 0,
  },
];

async function upsertUser(email: string, data: Record<string, unknown>): Promise<string> {
  const existing = await User.findOne({ email });
  if (existing) {
    await User.updateOne({ _id: existing._id }, { $set: data });
    return existing.id;
  }
  const created = await User.create({ email, name: data.name as string, ...data });
  console.log(
    `Created demo user document for ${email} — register this email via Better Auth first in real deployments, then re-run seed to set its role.`,
  );
  return created.id;
}

export async function seedDemoData(): Promise<{
  categories: number;
  listings: number;
  sellerId: string;
}> {
  // Roles (accounts are registered through Better Auth first in real use;
  // the seed only sets their roles / sellerStatus by email).
  await upsertUser(DEMO_ADMIN_EMAIL, {
    name: 'Bechedaw Admin',
    role: 'admin',
    sellerStatus: 'none',
  });
  const sellerId = await upsertUser(DEMO_SELLER_EMAIL, {
    name: 'Demo Seller',
    role: 'seller',
    sellerStatus: 'approved',
    businessName: 'Dhaka Pre-Loved Store',
    businessDescription: 'Quality-checked pre-owned electronics and goods.',
    phone: '01XXXXXXXXX',
    address: 'Mirpur, Dhaka',
  });
  await upsertUser(DEMO_BUYER_EMAIL, { name: 'Demo Buyer', role: 'user', sellerStatus: 'none' });

  const categoryIds = new Map<string, mongoose.Types.ObjectId>();
  for (const cat of CATEGORIES) {
    const existing = await Category.findOne({ name: cat.name });
    const doc = existing ?? (await Category.create({ ...cat, isActive: true }));
    categoryIds.set(cat.name, doc._id);
  }

  let listings = 0;
  for (const item of LISTINGS) {
    const exists = await Listing.findOne({ title: item.title, sellerId });
    if (exists) continue;
    await Listing.create({
      title: item.title,
      description: item.description,
      images: [`https://placehold.co/800x600?text=${encodeURIComponent(item.category)}`],
      price: item.price,
      categoryId: categoryIds.get(item.category),
      condition: item.condition,
      location: item.location,
      sellerId,
      status: item.status,
      isFeatured: item.isFeatured ?? false,
      views: item.views,
    });
    listings += 1;
  }

  return { categories: categoryIds.size, listings, sellerId };
}

async function main(): Promise<void> {
  await connectDb();
  const result = await seedDemoData();
  console.log(
    `Seed complete: ${result.categories} categories, ${result.listings} new listings (seller ${result.sellerId}).`,
  );
  console.log(
    `Roles set for: ${DEMO_ADMIN_EMAIL} (admin), ${DEMO_SELLER_EMAIL} (approved seller), ${DEMO_BUYER_EMAIL} (buyer).`,
  );
  await disconnectDb();
  process.exit(0);
}

const isRunDirectly =
  typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isRunDirectly) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
