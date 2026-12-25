import type { Request, Response } from 'express';
import { AppError } from '../../shared/AppError.js';
import { asyncHandler } from '../../shared/asyncHandler.js';
import { sendResponse } from '../../shared/sendResponse.js';
import * as adminService from './admin.service.js';

const requireAdmin = (req: Request) => {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user;
};

export const listUsers = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await adminService.listUsers(req.query);
  sendResponse(res, { message: 'Users retrieved', data, meta });
});

export const getUserDetail = asyncHandler(async (req: Request, res: Response) => {
  const detail = await adminService.getUserDetail(req.params.id as string);
  sendResponse(res, { message: 'User detail retrieved', data: detail });
});

export const banUser = asyncHandler(async (req: Request, res: Response) => {
  const { isBanned } = (req.validated?.body ?? req.body) as { isBanned: boolean };
  const user = await adminService.setUserBanned(
    req.params.id as string,
    isBanned,
    requireAdmin(req).id,
  );
  sendResponse(res, { message: isBanned ? 'User banned' : 'User unbanned', data: user });
});

export const setRole = asyncHandler(async (req: Request, res: Response) => {
  const { role } = (req.validated?.body ?? req.body) as { role: 'admin' | 'user' | 'seller' };
  const user = await adminService.setUserRole(req.params.id as string, role, requireAdmin(req).id);
  sendResponse(res, { message: 'User role updated', data: user });
});

export const listApplications = asyncHandler(async (req: Request, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const data = await adminService.listSellerApplications(status, search);
  sendResponse(res, { message: 'Seller applications retrieved', data });
});

export const reviewApplication = asyncHandler(async (req: Request, res: Response) => {
  const { decision } = (req.validated?.body ?? req.body) as { decision: 'approved' | 'rejected' | 'pending' };
  const application = await adminService.reviewApplication(
    req.params.id as string,
    decision,
    requireAdmin(req).id,
  );
  sendResponse(res, { message: `Application ${decision}`, data: application });
});

export const deleteApplication = asyncHandler(async (req: Request, res: Response) => {
  const application = await adminService.deleteApplication(
    req.params.id as string,
    requireAdmin(req).id,
  );
  sendResponse(res, { message: 'Application deleted', data: application });
});

export const listListings = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await adminService.listListings(req.query);
  sendResponse(res, { message: 'Listings retrieved', data, meta });
});

export const setListingStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = (req.validated?.body ?? req.body) as {
    status: 'pending' | 'active' | 'rejected';
  };
  if (status === 'pending') throw AppError.badRequest('Cannot set listing back to pending');
  const listing = await adminService.adminSetListingStatus(req.params.id as string, status);
  sendResponse(res, { message: 'Listing status updated', data: listing });
});

export const setFeatured = asyncHandler(async (req: Request, res: Response) => {
  const { isFeatured } = (req.validated?.body ?? req.body) as { isFeatured: boolean };
  const listing = await adminService.adminSetFeatured(req.params.id as string, isFeatured);
  sendResponse(res, { message: 'Listing featured flag updated', data: listing });
});

export const removeListing = asyncHandler(async (req: Request, res: Response) => {
  const listing = await adminService.adminRemoveListing(req.params.id as string);
  sendResponse(res, { message: 'Listing removed', data: listing });
});

export const listOrders = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await adminService.listOrders(req.query);
  sendResponse(res, { message: 'Orders retrieved', data, meta });
});

export const getOrder = asyncHandler(async (req: Request, res: Response) => {
  const order = await adminService.getOrder(req.params.id as string);
  sendResponse(res, { message: 'Order retrieved', data: order });
});

export const refundOrder = asyncHandler(async (req: Request, res: Response) => {
  const order = await adminService.refundOrder(req.params.id as string);
  sendResponse(res, { message: 'Refund processed', data: order });
});

export const listTransactions = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await adminService.listTransactions(req.query);
  sendResponse(res, { message: 'Transactions retrieved', data, meta });
});

export const listReviews = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await adminService.listReviews(req.query);
  sendResponse(res, { message: 'Reviews retrieved', data, meta });
});

export const deleteReview = asyncHandler(async (req: Request, res: Response) => {
  await adminService.deleteReview(req.params.id as string, requireAdmin(req).id, true);
  sendResponse(res, { message: 'Review deleted', data: {} });
});
