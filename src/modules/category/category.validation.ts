import { z } from 'zod';

// Multipart forms send booleans as "true"/"false" strings.
const multipartBoolean = z.preprocess(
  (v) => (v === 'true' ? true : v === 'false' ? false : v),
  z.boolean().optional(),
);

export const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional(),
  // Retained image URL on edit; "" is the explicit clear sentinel.
  image: z.union([z.string().url().max(500), z.literal('')]).optional(),
  isActive: multipartBoolean,
});

export const updateCategorySchema = createCategorySchema.partial();

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
