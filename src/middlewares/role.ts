import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../modules/user/user.model.js';
import { AppError } from '../shared/AppError.js';

/** Must run after `requireAuth`. Banned users are already rejected there (403). */
export const requireRole =
  (...roles: UserRole[]) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(AppError.unauthorized('Authentication required'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(AppError.forbidden('Insufficient permissions'));
      return;
    }
    next();
  };

/** Approved sellers only (admins pass too — they manage the platform). */
export const requireApprovedSeller = (req: Request, _res: Response, next: NextFunction): void => {
  if (!req.user) {
    next(AppError.unauthorized('Authentication required'));
    return;
  }
  const approved =
    req.user.role === 'admin' ||
    (req.user.role === 'seller' && req.user.sellerStatus === 'approved');
  if (!approved) {
    next(AppError.forbidden('Approved seller account required'));
    return;
  }
  next();
};
