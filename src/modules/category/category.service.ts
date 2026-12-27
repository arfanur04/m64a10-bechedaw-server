import mongoose, { type Model } from 'mongoose';
import { uploadImage } from '../../config/cloudinary.js';
import { AppError } from '../../shared/AppError.js';
import { Category, type CategoryDocument } from './category.model.js';
import { Listing } from '../listing/listing.model.js';
import type { CreateCategoryInput, UpdateCategoryInput } from './category.validation.js';

export type CategoryWithCount = Pick<CategoryDocument, '_id' | 'name' | 'description' | 'image' | 'isActive' | 'createdAt' | 'updatedAt'> & {
  listingCount: number;
};

export async function listCategories(activeOnly = true, search?: string): Promise<CategoryWithCount[]> {
  const filter: Record<string, unknown> = activeOnly ? { isActive: true } : {};
  const q = search?.trim();
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { description: rx }];
  }
  const [categories, counts] = await Promise.all([
    Category.find(filter).sort({ name: 1 }).lean(),
    Listing.aggregate<{ _id: unknown; count: number }>([
      { $match: { isDeleted: false } },
      { $group: { _id: '$categoryId', count: { $sum: 1 } } },
    ]),
  ]);
  const countByCategory = new Map(counts.map((r) => [String(r._id), r.count]));
  return categories.map((c) => ({ ...(c as unknown as CategoryWithCount), listingCount: countByCategory.get(String(c._id)) ?? 0 }));
}

export async function getCategoryById(id: string): Promise<CategoryDocument> {
  if (!mongoose.Types.ObjectId.isValid(id)) throw AppError.notFound('Category not found');
  const category = await Category.findById(id);
  if (!category) throw AppError.notFound('Category not found');
  return category;
}

export async function createCategory(
  input: CreateCategoryInput,
  imageFile?: Express.Multer.File,
): Promise<CategoryDocument> {
  const image = imageFile ? (await uploadImage(imageFile.buffer)).secureUrl : input.image || undefined;
  return Category.create({ ...input, image });
}

export async function updateCategory(
  id: string,
  input: UpdateCategoryInput,
  imageFile?: Express.Multer.File,
): Promise<CategoryDocument> {
  const category = await Category.findById(id);
  if (!category) throw AppError.notFound('Category not found');
  if (input.name !== undefined) category.name = input.name;
  if (input.description !== undefined) category.description = input.description;
  if (input.isActive !== undefined) category.isActive = input.isActive;
  if (imageFile) {
    category.image = (await uploadImage(imageFile.buffer)).secureUrl;
  } else if (input.image !== undefined) {
    // Retained URL, or "" to clear the image.
    category.image = input.image || undefined;
  }
  await category.save();
  return category;
}

/** Blocked while any listing references this category. */
export async function deleteCategory(id: string): Promise<void> {
  const category = await getCategoryById(id);
  const ListingModel = mongoose.models.Listing as Model<Record<string, unknown>> | undefined;
  if (ListingModel) {
    const count = await ListingModel.countDocuments({ categoryId: category._id });
    if (count > 0) {
      throw AppError.badRequest('Cannot delete a category that has listings');
    }
  }
  await category.deleteOne();
}
