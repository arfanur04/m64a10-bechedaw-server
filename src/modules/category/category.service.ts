import mongoose, { type Model } from 'mongoose';
import { AppError } from '../../shared/AppError.js';
import { Category, type CategoryDocument } from './category.model.js';
import type { CreateCategoryInput, UpdateCategoryInput } from './category.validation.js';

export async function listCategories(activeOnly = true, search?: string): Promise<CategoryDocument[]> {
  const filter: Record<string, unknown> = activeOnly ? { isActive: true } : {};
  const q = search?.trim();
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { description: rx }];
  }
  return Category.find(filter).sort({ name: 1 });
}

export async function getCategoryById(id: string): Promise<CategoryDocument> {
  if (!mongoose.Types.ObjectId.isValid(id)) throw AppError.notFound('Category not found');
  const category = await Category.findById(id);
  if (!category) throw AppError.notFound('Category not found');
  return category;
}

export async function createCategory(input: CreateCategoryInput): Promise<CategoryDocument> {
  return Category.create(input);
}

export async function updateCategory(
  id: string,
  input: UpdateCategoryInput,
): Promise<CategoryDocument> {
  const category = await Category.findByIdAndUpdate(
    id,
    { $set: input },
    {
      returnDocument: 'after',
      runValidators: true,
    },
  );
  if (!category) throw AppError.notFound('Category not found');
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
