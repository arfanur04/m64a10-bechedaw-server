import { z } from 'zod';
import { shippingAddressSchema } from '../order/order.validation.js';

/** Only `listingId` + `shippingAddress` are accepted — price is read from the DB. */
export const checkoutSchema = z.object({
  listingId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid listing id'),
  shippingAddress: shippingAddressSchema,
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;
