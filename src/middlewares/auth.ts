import type { NextFunction, Request, Response } from 'express';
import { createLocalJWKSet, createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { env } from '../config/env.js';
import { User, type UserDocument } from '../modules/user/user.model.js';
import { AppError } from '../shared/AppError.js';
import { asyncHandler } from '../shared/asyncHandler.js';

type Jwks = ReturnType<typeof createLocalJWKSet> | ReturnType<typeof createRemoteJWKSet>;
type JwksResolver = () => Jwks;

let resolver: JwksResolver = () => createRemoteJWKSet(new URL(env.BETTER_AUTH_JWKS_URL));

/** Test seam: inject a local JWKS instead of fetching the remote one. */
export function setJwksResolverForTesting(fn: JwksResolver): void {
  resolver = fn;
}

export async function verifyAccessToken(token: string): Promise<JWTPayload> {
  const { payload } = await jwtVerify(token, resolver(), {
    issuer: env.BETTER_AUTH_ISSUER,
    audience: env.BETTER_AUTH_AUDIENCE,
  });
  return payload;
}

/**
 * Verify `Authorization: Bearer <jwt>` against the Better Auth JWKS URL
 * (issuer + audience checked), then load the user from the `users`
 * collection. Role / sellerStatus / isBanned always come from the DB.
 */
export const requireAuth = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.get('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw AppError.unauthorized('Missing Bearer token');
    }

    let payload: JWTPayload;
    try {
      payload = await verifyAccessToken(token);
    } catch {
      throw AppError.unauthorized('Invalid or expired token');
    }

    const subject = typeof payload.sub === 'string' ? payload.sub : null;
    if (!subject) throw AppError.unauthorized('Token missing subject');

    const or: Record<string, string>[] = [{ authId: subject }];
    if (/^[0-9a-fA-F]{24}$/.test(subject)) or.unshift({ _id: subject });
    const user: UserDocument | null = await User.findOne({ $or: or });
    if (!user) throw AppError.unauthorized('User not found');
    if (user.isBanned) throw AppError.forbidden('This account has been banned');

    req.user = user;
    next();
  },
);
