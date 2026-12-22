import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../shared/AppError.js';

export const errorHandler = (
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  void req;
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      ...(err.errors !== undefined ? { errors: err.errors } : {}),
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }

  // Mongoose duplicate key
  const mongoErr = err as { code?: number; keyPattern?: Record<string, unknown> };
  if (mongoErr && mongoErr.code === 11000) {
    const field = mongoErr.keyPattern ? Object.keys(mongoErr.keyPattern).join(', ') : 'field';
    res.status(409).json({ success: false, message: `Duplicate value for ${field}` });
    return;
  }

  if (err instanceof SyntaxError) {
    res.status(400).json({ success: false, message: 'Invalid JSON body' });
    return;
  }

  req.log?.error({ err }, 'Unhandled error');
  res.status(500).json({ success: false, message: 'Internal server error' });
};
