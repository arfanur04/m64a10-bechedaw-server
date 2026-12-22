import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { env } from '../src/config/env.js';
import { setJwksResolverForTesting } from '../src/middlewares/auth.js';
import { User, type UserRole, type SellerStatus } from '../src/modules/user/user.model.js';

let replSet: MongoMemoryReplSet | null = null;
let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'] | null = null;

export interface CreatedUser {
  id: string;
  email: string;
  role: UserRole;
  sellerStatus: SellerStatus;
  token: string;
}

export async function setupTestDb(): Promise<void> {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const uri = replSet.getUri('bechedaw-test');
  await mongoose.connect(uri);

  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const publicJwk = await exportJWK(pair.publicKey);
  const jwks = createLocalJWKSet({
    keys: [{ ...publicJwk, kid: 'test-kid', use: 'sig', alg: 'ES256' }],
  });
  setJwksResolverForTesting(() => jwks);
}

export async function teardownTestDb(): Promise<void> {
  await mongoose.disconnect();
  await replSet?.stop();
  replSet = null;
}

export async function resetDb(): Promise<void> {
  const collections = (await mongoose.connection.db?.collections()) ?? [];
  for (const c of collections) await c.deleteMany({});
}

export async function signToken(userId: string): Promise<string> {
  if (!privateKey) throw new Error('Test DB not set up');
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: 'test-kid' })
    .setSubject(userId)
    .setIssuer(env.BETTER_AUTH_ISSUER)
    .setAudience(env.BETTER_AUTH_AUDIENCE)
    .setExpirationTime('1h')
    .sign(privateKey);
}

export async function createUser(
  overrides: Partial<{
    name: string;
    email: string;
    role: UserRole;
    sellerStatus: SellerStatus;
    isBanned: boolean;
    phone: string;
    address: string;
    businessName: string;
  }> = {},
): Promise<CreatedUser> {
  const email = overrides.email ?? `user-${randomUUID()}@test.local`;
  const user = await User.create({
    name: overrides.name ?? 'Test User',
    email,
    role: overrides.role ?? 'user',
    sellerStatus: overrides.sellerStatus ?? 'none',
    isBanned: overrides.isBanned ?? false,
    ...(overrides.phone ? { phone: overrides.phone } : {}),
    ...(overrides.address ? { address: overrides.address } : {}),
    ...(overrides.businessName ? { businessName: overrides.businessName } : {}),
  });
  const token = await signToken(user.id);
  return { id: user.id, email, role: user.role, sellerStatus: user.sellerStatus, token };
}

export const authHeader = (token: string) => ({ Authorization: `Bearer ${token}` });
