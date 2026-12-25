import { z } from 'zod';

export const banUserSchema = z.object({ isBanned: z.boolean() });

export const setRoleSchema = z.object({
  role: z.enum(['admin', 'user', 'seller']),
});

export const reviewApplicationSchema = z.object({
  decision: z.enum(['approved', 'rejected', 'pending']),
});

export const listingStatusSchema = z.object({
  status: z.enum(['pending', 'active', 'rejected']),
});

export const featuredSchema = z.object({ isFeatured: z.boolean() });

export const adminListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.string().trim().max(50).optional(),
  role: z.enum(['admin', 'user', 'seller']).optional(),
  paymentStatus: z.string().trim().max(50).optional(),
  dateFrom: z.string().trim().max(40).optional(),
  dateTo: z.string().trim().max(40).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'views']).optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  sellerId: z.string().trim().max(50).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});
