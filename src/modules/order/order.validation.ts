import { z } from 'zod';

export const shippingAddressSchema = z.union([
  z.string().trim().min(1).max(500),
  z
    .object({
      name: z.string().trim().min(1).max(100),
      phone: z.string().trim().min(1).max(30),
      address: z.string().trim().min(1).max(500),
      city: z.string().trim().max(100).optional(),
      notes: z.string().trim().max(500).optional(),
    })
    .passthrough(),
]);

export const createOrderSchema = z.object({
  listingId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid listing id'),
  shippingAddress: shippingAddressSchema,
});

export const refundRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
