import mongoose, { Schema, type HydratedDocument, type Model } from 'mongoose';

export interface ICategory {
  name: string;
  description?: string;
  image?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type CategoryDocument = HydratedDocument<ICategory>;

const categorySchema = new Schema<ICategory>(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 500 },
    image: { type: String },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, collection: 'categories' },
);

export const Category: Model<ICategory> =
  (mongoose.models.Category as Model<ICategory> | undefined) ??
  mongoose.model<ICategory>('Category', categorySchema);
