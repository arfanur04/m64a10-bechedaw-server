import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';
import { AppError } from '../shared/AppError.js';

interface Schemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/**
 * Validate request parts with Zod and store parsed values on `req.validated`.
 * Unparsed (raw) values are left untouched on req for handlers that need them
 * (e.g. Stripe webhook raw body), but controllers should read `req.validated`.
 */
export const validate =
  (schemas: Schemas) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const validated: NonNullable<Request['validated']> = {};
      if (schemas.body) {
        validated.body = schemas.body.parse(req.body ?? {});
        req.body = validated.body;
      }
      if (schemas.query) {
        // Express 5 exposes `req.query` as a getter — do not assign to it;
        // controllers read the parsed value from `req.validated.query`.
        validated.query = schemas.query.parse(req.query);
      }
      if (schemas.params) {
        validated.params = schemas.params.parse(req.params);
      }
      req.validated = validated;
      next();
    } catch (err) {
      next(err instanceof AppError ? err : err);
    }
  };
