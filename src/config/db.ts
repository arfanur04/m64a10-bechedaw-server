import mongoose from 'mongoose';
import { env } from './env.js';

/**
 * Cached connection for serverless (Vercel): reuse the same promise/connection
 * across warm invocations instead of opening a new connection per request.
 */
interface DbCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

const globalForDb = globalThis as unknown as { __bechedawDb?: DbCache };
const cache: DbCache = globalForDb.__bechedawDb ?? { conn: null, promise: null };
globalForDb.__bechedawDb = cache;

export async function connectDb(uri: string = env.MONGODB_URI): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    cache.conn = mongoose;
    return mongoose;
  }
  if (!cache.promise) {
    cache.promise = mongoose.connect(uri, {
      dbName: env.MONGODB_DB,
      maxPoolSize: 10,
      // 15s: enough for cold Atlas primary discovery; the cached promise
      // above is discarded on failure so the next call retries fresh.
      serverSelectionTimeoutMS: 15_000,
    });
  }
  try {
    cache.conn = await cache.promise;
  } catch (err) {
    cache.promise = null;
    throw err;
  }
  return cache.conn;
}

export async function disconnectDb(): Promise<void> {
  cache.conn = null;
  cache.promise = null;
  await mongoose.disconnect();
}
