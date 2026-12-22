import { z } from 'zod';

export const createSellerApplicationSchema = z.object({
  businessName: z.string().trim().min(1).max(150),
  businessDescription: z.string().trim().max(1000).optional(),
  /** Used when no file is uploaded (tests / external reference). Prefer the `nid` file upload. */
  nidOrDocument: z.string().trim().max(500).optional(),
});

export type CreateSellerApplicationInput = z.infer<typeof createSellerApplicationSchema>;
