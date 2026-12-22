import { z } from 'zod';

// NOTE: `role`, `sellerStatus` and `isBanned` are intentionally absent /
// stripped (Zod strips unknown keys) — clients can never set them.
export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(300).optional(),
  profileImage: z.string().url().max(500).optional(),
  businessName: z.string().trim().max(150).optional(),
  businessDescription: z.string().trim().max(1000).optional(),
});

export const onboardingSchema = z.object({
  businessName: z.string().trim().min(1).max(150).optional(),
  businessDescription: z.string().trim().max(1000).optional(),
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(300).optional(),
});

export const wishlistSchema = z.object({
  listingId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid listing id'),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type OnboardingInput = z.infer<typeof onboardingSchema>;
