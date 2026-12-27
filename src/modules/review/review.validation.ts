import { z } from 'zod';

export const createReviewSchema = z.object({
  orderId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid order id'),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
});

export type CreateReviewInput = z.infer<typeof createReviewSchema>;

export const updateReviewSchema = z
  .object({
    rating: z.number().int().min(1).max(5).optional(),
    comment: z.string().trim().max(1000).optional(),
  })
  .refine((v) => v.rating !== undefined || v.comment !== undefined, {
    message: 'Nothing to update',
  });

export type UpdateReviewInput = z.infer<typeof updateReviewSchema>;
