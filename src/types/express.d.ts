import type { UserDocument } from '../modules/user/user.model.js';

declare global {
  namespace Express {
    interface Request {
      user?: UserDocument;
      /** Zod-validated input placed here by the `validate` middleware. */
      validated?: {
        body?: unknown;
        query?: unknown;
        params?: unknown;
      };
      /** Raw body preserved for Stripe webhook signature verification. */
      rawBody?: Buffer;
    }
  }
}

export {};
