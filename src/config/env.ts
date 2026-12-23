import { config } from 'dotenv';
import { z } from 'zod';

config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/m64a10-bechedaw'),
  /** Database name — the Next.js client reads the same variable so both apps share one DB. */
  MONGODB_DB: z.string().min(1).default('m64a10-bechedaw'),
  CLIENT_URL: z.string().url().default('http://localhost:3000'),
  BETTER_AUTH_URL: z.string().url().default('http://localhost:3000'),
  BETTER_AUTH_JWKS_URL: z.string().url().optional(),
  STRIPE_SECRET_KEY: z.string().optional().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().optional().default(''),
  CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
  CLOUDINARY_API_KEY: z.string().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().optional().default(''),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().optional().default('gemini-2.5-flash'),
  ADMIN_EMAIL: z.string().email().optional().default('admin@bechedaw.com'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid environment variables: ${parsed.error.message}`);
}

const data = parsed.data;

export const env = {
  ...data,
  /** Better Auth JWT plugin serves JWKS at /api/auth/jwks by default. */
  BETTER_AUTH_JWKS_URL: data.BETTER_AUTH_JWKS_URL ?? `${data.BETTER_AUTH_URL}/api/auth/jwks`,
  /** JWT plugin default issuer/audience is the auth base URL. */
  BETTER_AUTH_ISSUER: data.BETTER_AUTH_URL,
  BETTER_AUTH_AUDIENCE: data.BETTER_AUTH_URL,
};

export type Env = typeof env;
