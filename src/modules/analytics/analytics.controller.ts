import type { Request, Response } from 'express';
import { AppError } from '../../shared/AppError.js';
import { asyncHandler } from '../../shared/asyncHandler.js';
import { sendResponse } from '../../shared/sendResponse.js';
import * as analyticsService from './analytics.service.js';

const requireUser = (req: Request) => {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user;
};

export const buyerAnalytics = asyncHandler(async (req: Request, res: Response) => {
  const data = await analyticsService.getBuyerAnalytics(requireUser(req).id);
  sendResponse(res, { message: 'Buyer analytics retrieved', data });
});

export const sellerAnalytics = asyncHandler(async (req: Request, res: Response) => {
  const data = await analyticsService.getSellerAnalytics(
    requireUser(req).id,
    req.query.topStatus === 'active' ? 'active' : undefined,
  );
  sendResponse(res, { message: 'Seller analytics retrieved', data });
});

export const adminAnalytics = asyncHandler(async (_req: Request, res: Response) => {
  const data = await analyticsService.getAdminAnalytics();
  sendResponse(res, { message: 'Admin analytics retrieved', data });
});
