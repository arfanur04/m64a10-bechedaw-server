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
    image: 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=800&q=80',
  },
  {
    name: 'Laptops & Computers',
    description: 'Laptops, desktops and accessories',
    image: 'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=800&q=80',
  },
  {
    name: 'Bikes',
    description: 'Bicycles and motorbikes',
    image: 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&w=800&q=80',
  },
  {
    name: 'Furniture',
    description: 'Home and office furniture',
    image: 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?auto=format&fit=crop&w=800&q=80',
  },
  {
    name: 'Fashion',
    description: 'Clothing, shoes and accessories',
    image: 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=800&q=80',
  },
  {
    name: 'Home Appliances',
    description: 'Kitchen and household appliances',
    image: 'https://images.unsplash.com/photo-1571175443880-49e1d25b2bc5?auto=format&fit=crop&w=800&q=80',
  },
  {
    name: 'Books',
    description: 'Books and educational materials',
    image: 'https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=800&q=80',
  },
  {
    name: 'Watches',
    description: 'Wrist watches and smart watches',
    image: 'https://images.unsplash.com/photo-1523170335258-f5ed11844a49?auto=format&fit=crop&w=800&q=80',
  },
];

interface SeedListing {
  title: string;
  description: string;
  image: string;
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
    image: 'https://images.unsplash.com/photo-1510557880182-3d4d3cba35a5?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1610945415295-d9bbf067e59c?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1567581935884-3349723552ca?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1593640408182-31c70c8268f5?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1485965120184-e220f721d03e?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1538688525198-9b88f6f53126?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1592078615290-033ee584e267?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1551028719-00167b16eac5?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1584568694244-14fbdf83bd30?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1585515320310-259814833e62?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1546868871-7041f2a55e12?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1524805444758-089113d48a6d?auto=format&fit=crop&w=800&q=80',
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
    image: 'https://images.unsplash.com/photo-1574944985070-8f3ebc6b79d2?auto=format&fit=crop&w=800&q=80',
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
    if (existing) {
      // Refresh the photo so re-running the seed replaces old placeholder images.
      if (existing.image !== cat.image) {
        await Category.updateOne({ _id: existing._id }, { $set: { image: cat.image } });
      }
      categoryIds.set(cat.name, existing._id);
      continue;
    }
    const doc = await Category.create({ ...cat, isActive: true });
    categoryIds.set(cat.name, doc._id);
  }

  let listings = 0;
  for (const item of LISTINGS) {
    const exists = await Listing.findOne({ title: item.title, sellerId });
    if (exists) {
      // Refresh the photo (e.g. placeholder -> real image) instead of skipping.
      if (exists.images?.[0] !== item.image) {
        await Listing.updateOne({ _id: exists._id }, { $set: { images: [item.image] } });
      }
      continue;
    }
    await Listing.create({
      title: item.title,
      description: item.description,
      images: [item.image],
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
