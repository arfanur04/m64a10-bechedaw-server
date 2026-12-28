import type { Request, Response } from 'express';
import { AppError } from '../../shared/AppError.js';
import { asyncHandler } from '../../shared/asyncHandler.js';
import { sendResponse } from '../../shared/sendResponse.js';
import * as reviewService from './review.service.js';
import type { CreateReviewInput, UpdateReviewInput } from './review.validation.js';

const requireUser = (req: Request) => {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user;
};

export const listMyReviews = asyncHandler(async (req: Request, res: Response) => {
  const reviews = await reviewService.listMyReviews(requireUser(req).id);
  sendResponse(res, { message: 'My reviews retrieved', data: reviews });
});

export const createReview = asyncHandler(async (req: Request, res: Response) => {
  const input = (req.validated?.body ?? req.body) as CreateReviewInput;
  const review = await reviewService.createReview(requireUser(req).id, input);
  sendResponse(res, { statusCode: 201, message: 'Review created', data: review });
});

export const listSellerReviews = asyncHandler(async (req: Request, res: Response) => {
  const result = await reviewService.listReviewsForSeller(req.params.sellerId as string, req.query);
  sendResponse(res, {
    message: 'Seller reviews retrieved',
    data: result.data,
    meta: result.meta,
  });
});

export const listTestimonials = asyncHandler(async (_req: Request, res: Response) => {
  const testimonials = await reviewService.listTestimonials();
  sendResponse(res, { message: 'Testimonials retrieved', data: testimonials });
});

export const updateReview = asyncHandler(async (req: Request, res: Response) => {
  const input = (req.validated?.body ?? req.body) as UpdateReviewInput;
  const review = await reviewService.updateReview(req.params.id as string, requireUser(req).id, input);
  sendResponse(res, { message: 'Review updated', data: review });
});

export const deleteReview = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  await reviewService.deleteReview(req.params.id as string, user.id, user.role === 'admin');
  sendResponse(res, { message: 'Review deleted', data: {} });
});
