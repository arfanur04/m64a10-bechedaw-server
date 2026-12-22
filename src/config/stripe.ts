import Stripe from 'stripe';
import { env } from './env.js';
import { AppError } from '../shared/AppError.js';

let client: Stripe | null = null;

export function getStripe(): Stripe {
  if (client) return client;
  if (!env.STRIPE_SECRET_KEY) {
    throw new AppError(500, 'Stripe is not configured (STRIPE_SECRET_KEY missing)');
  }
  client = new Stripe(env.STRIPE_SECRET_KEY);
  return client;
}

/** Test seam: inject a fake Stripe client (tests only). */
export function setStripeClientForTesting(fake: Stripe | null): void {
  client = fake;
}
