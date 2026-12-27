import { z } from 'zod';

const condition = z.enum(['new', 'like-new', 'used', 'refurbished']);

// Multipart forms can't send a real array reliably (a single value arrives
// as a string, and the edit form sends the retained URLs as one JSON field),
// so normalize string / JSON-string / array shapes to an array of URL strings.
const imagesField = z.preprocess((value) => {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Not JSON — a single URL sent as its own field.
    }
    return [value];
  }
  return value;
}, z.array(z.string().url().max(500)).max(5).optional());

// status / sellerId / views etc. are stripped — never client-set.
export const createListingSchema = z.object({
  title: z.string().trim().min(1).max(150),
  description: z.string().trim().min(1).max(5000),
  images: imagesField,
  price: z.coerce.number().positive().max(100_000_000),
  categoryId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid category id'),
  condition,
  location: z.string().trim().min(1).max(100),
});

export const updateListingSchema = createListingSchema.partial();

export const listingQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  q: z.string().trim().max(100).optional(),
  categoryId: z
    .string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .optional(),
  category: z.string().trim().max(100).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  condition: condition.optional(),
  location: z.string().trim().max(100).optional(),
  sort: z.enum(['price_asc', 'price_desc', 'newest', 'views']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  featured: z.enum(['true', 'false']).optional(),
});

export type CreateListingInput = z.infer<typeof createListingSchema>;
export type UpdateListingInput = z.infer<typeof updateListingSchema>;
export type ListingQuery = z.infer<typeof listingQuerySchema>;
