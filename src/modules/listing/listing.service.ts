import mongoose, { type Model } from 'mongoose';
import { uploadImage } from '../../config/cloudinary.js';
import { AppError } from '../../shared/AppError.js';
import { buildMeta, parsePagination, type PaginationMeta } from '../../shared/pagination.js';
import { createNotification, notifyAdmins } from '../notification/notification.service.js';
import { User } from '../user/user.model.js';
import { Listing, type ListingDocument } from './listing.model.js';
import type { CreateListingInput, ListingQuery, UpdateListingInput } from './listing.validation.js';

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function uploadFiles(files?: Express.Multer.File[]): Promise<string[]> {
  if (!files || files.length === 0) return [];
  const uploaded = await Promise.all(files.map((f) => uploadImage(f.buffer)));
  return uploaded.map((u) => u.secureUrl);
}

export async function createListing(
  sellerId: string,
  input: CreateListingInput,
  files?: Express.Multer.File[],
): Promise<ListingDocument> {
  const uploadedUrls = await uploadFiles(files);
  const images = [...uploadedUrls, ...(input.images ?? [])].slice(0, 5);
  const listing = await Listing.create({
    title: input.title,
    description: input.description,
    images,
    price: input.price,
    categoryId: input.categoryId,
    condition: input.condition,
    location: input.location,
    sellerId,
    status: 'pending',
  });

  await createNotification({
    userId: sellerId,
    type: 'system',
    message: `Your listing "${listing.title}" was submitted and is pending admin review.`,
    link: '/dashboard/seller/listings',
  });
  const seller = await User.findById(sellerId).select('name businessName').lean();
  const sellerLabel = seller?.businessName ?? seller?.name ?? 'A seller';
  await notifyAdmins({
    type: 'system',
    message: `New listing "${listing.title}" from ${sellerLabel} is pending review.`,
    link: '/dashboard/admin/listings',
  });

  return listing;
}

export async function getOwnedListing(
  id: string,
  sellerId: string,
  isAdmin = false,
): Promise<ListingDocument> {
  if (!mongoose.Types.ObjectId.isValid(id)) throw AppError.notFound('Listing not found');
  const listing = await Listing.findOne({ _id: id, isDeleted: false });
  if (!listing) throw AppError.notFound('Listing not found');
  if (!isAdmin && listing.sellerId !== sellerId) {
    throw AppError.forbidden('You do not own this listing');
  }
  return listing;
}

async function assertNoOrderInProgress(listingId: string): Promise<boolean> {
  const OrderModel = mongoose.models.Order as Model<Record<string, unknown>> | undefined;
  if (!OrderModel) return false;
  const count = await OrderModel.countDocuments({
    listingId,
    status: { $in: ['pending', 'confirmed', 'shipped'] },
    paymentStatus: { $in: ['unpaid', 'paid'] },
  });
  return count > 0;
}

export async function updateListing(
  id: string,
  sellerId: string,
  input: UpdateListingInput,
  files?: Express.Multer.File[],
): Promise<ListingDocument> {
  const listing = await getOwnedListing(id, sellerId);
  if (listing.status === 'sold') throw AppError.badRequest('Sold listings cannot be edited');

  if (input.price !== undefined && input.price !== listing.price) {
    if (await assertNoOrderInProgress(id)) {
      throw AppError.badRequest('Price cannot be changed while an order is in progress');
    }
  }

  const uploadedUrls = await uploadFiles(files);
  const updates: Record<string, unknown> = { ...input };
  // Apply the image set whenever files were uploaded OR the client sent the
  // retained-existing list (edit form) — the latter makes removals, including
  // deleting every photo, persist even with no new uploads.
  if (uploadedUrls.length > 0 || input.images !== undefined) {
    updates.images = [...uploadedUrls, ...(input.images ?? listing.images)].slice(0, 5);
  }
  Object.keys(updates).forEach((k) => updates[k] === undefined && delete updates[k]);

  listing.set(updates);
  await listing.save();
  return listing;
}

export async function softDeleteListing(id: string, sellerId: string): Promise<void> {
  const listing = await getOwnedListing(id, sellerId);
  listing.isDeleted = true;
  await listing.save();
}

export async function getMyListings(
  sellerId: string,
  query: Record<string, unknown>,
): Promise<{ data: ListingDocument[]; meta: PaginationMeta }> {
  const { page, limit, skip } = parsePagination(query);
  const filter: Record<string, unknown> = { sellerId, isDeleted: false };
  // Status/search filtering happens here (not on a client-loaded first 100)
  // so filtered totals and pagination stay correct at any catalog size.
  if (
    typeof query.status === 'string' &&
    ['pending', 'active', 'rejected', 'sold'].includes(query.status)
  ) {
    filter.status = query.status;
  }
  if (typeof query.search === 'string' && query.search.trim()) {
    filter.title = new RegExp(escapeRegex(query.search.trim()), 'i');
  }
  const [data, total] = await Promise.all([
    Listing.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Listing.countDocuments(filter),
  ]);
  return { data, meta: buildMeta(total, { page, limit, skip }) };
}

/** Public detail: only active listings, increments views atomically. */
export async function getPublicListing(id: string): Promise<ListingDocument> {
  if (!mongoose.Types.ObjectId.isValid(id)) throw AppError.notFound('Listing not found');
  const listing = await Listing.findOneAndUpdate(
    { _id: id, status: 'active', isDeleted: false },
    { $inc: { views: 1 } },
    { returnDocument: 'after' },
  );
  if (!listing) throw AppError.notFound('Listing not found');
  return listing;
}

export interface PublicListResult {
  data: ListingDocument[];
  meta: PaginationMeta;
}

export async function listPublicListings(query: ListingQuery): Promise<PublicListResult> {
  const filter: Record<string, unknown> = { status: 'active', isDeleted: false };

  const searchTerm = query.search ?? query.q;
  if (searchTerm) {
    const rx = new RegExp(escapeRegex(searchTerm), 'i');
    filter.$or = [{ title: rx }, { description: rx }];
  }
  if (query.categoryId) filter.categoryId = query.categoryId;
  if (query.category && !query.categoryId) {
    // Resolve a category *name* filter to its id (no match → empty result set).
    const CategoryModel = mongoose.models.Category as
      Model<{ _id: mongoose.Types.ObjectId; name: string }> | undefined;
    if (CategoryModel) {
      const cat = await CategoryModel.findOne({
        name: new RegExp(`^${escapeRegex(query.category)}$`, 'i'),
      });
      filter.categoryId = cat ? cat._id : new mongoose.Types.ObjectId();
    }
  }
  if (query.condition) filter.condition = query.condition;
  if (query.location) filter.location = new RegExp(escapeRegex(query.location), 'i');
  if (query.featured === 'true') filter.isFeatured = true;
  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    filter.price = {
      ...(query.minPrice !== undefined ? { $gte: query.minPrice } : {}),
      ...(query.maxPrice !== undefined ? { $lte: query.maxPrice } : {}),
    };
  }

  const sort: Record<string, 1 | -1> =
    query.sort === 'price_asc'
      ? { price: 1 }
      : query.sort === 'price_desc'
        ? { price: -1 }
        : query.sort === 'views'
          ? { views: -1, createdAt: -1 }
          : { createdAt: -1 };

  const { page, limit, skip } = parsePagination(query as unknown as Record<string, unknown>);
  const [data, total] = await Promise.all([
    Listing.find(filter)
      .populate('categoryId', 'name image')
      .populate('sellerId', 'name profileImage businessName')
      .sort(sort)
      .skip(skip)
      .limit(limit),
    Listing.countDocuments(filter),
  ]);
  return { data, meta: buildMeta(total, { page, limit, skip }) };
}

// --- Admin helpers (used by the admin module) ---

export async function adminSetListingStatus(
  id: string,
  status: 'pending' | 'active' | 'rejected',
): Promise<ListingDocument> {
  const listing = await Listing.findOne({ _id: id, isDeleted: false });
  if (!listing) throw AppError.notFound('Listing not found');
  listing.status = status;
  await listing.save();
  await createNotification({
    userId: listing.sellerId,
    type: 'listing_decision',
    message:
      status === 'active'
        ? `Your listing "${listing.title}" was approved and is now live.`
        : status === 'pending'
          ? `Your listing "${listing.title}" is now pending review.`
          : `Your listing "${listing.title}" was rejected.`,
    // Approved listings are live on the public page; pending/rejected ones
    // 404 there, so send the seller to their listings instead.
    link: status === 'active' ? `/listings/${listing.id}` : '/dashboard/seller/listings',
  });
  return listing;
}

export async function adminSetFeatured(id: string, featured: boolean): Promise<ListingDocument> {
  const listing = await Listing.findById(id);
  if (!listing) throw AppError.notFound('Listing not found');
  listing.isFeatured = featured;
  await listing.save();
  return listing;
}

export async function adminRemoveListing(id: string): Promise<ListingDocument> {
  const listing = await Listing.findById(id);
  if (!listing) throw AppError.notFound('Listing not found');
  listing.isDeleted = true;
  await listing.save();
  return listing;
}
