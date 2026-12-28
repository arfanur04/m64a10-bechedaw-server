import type { Request, Response } from 'express';
import { AppError } from '../../shared/AppError.js';
import { asyncHandler } from '../../shared/asyncHandler.js';
import { sendResponse } from '../../shared/sendResponse.js';
import * as userService from './user.service.js';
import type { OnboardingInput, UpdateProfileInput } from './user.validation.js';

const requireUser = (req: Request) => {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user;
};

export const getMe = asyncHandler(async (req: Request, res: Response) => {
  const user = await userService.getProfile(requireUser(req).id);
  sendResponse(res, { message: 'Profile retrieved', data: user });
});

export const updateMe = asyncHandler(async (req: Request, res: Response) => {
  const input = (req.validated?.body ?? req.body) as UpdateProfileInput;
  const user = await userService.updateProfile(requireUser(req).id, input);
  sendResponse(res, { message: 'Profile updated', data: user });
});

export const uploadAvatar = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) throw AppError.badRequest('Avatar image is required');
  const user = await userService.uploadAvatar(requireUser(req).id, req.file);
  sendResponse(res, { message: 'Avatar uploaded', data: user });
});

export const onboardSeller = asyncHandler(async (req: Request, res: Response) => {
  const input = (req.validated?.body ?? {}) as OnboardingInput;
  const user = await userService.onboardAsSeller(requireUser(req), input);
  sendResponse(res, { message: 'Seller onboarding submitted', data: user });
});

export const getMyWishlist = asyncHandler(async (req: Request, res: Response) => {
  const items = await userService.getMyWishlist(requireUser(req).id);
  sendResponse(res, { message: 'Wishlist retrieved', data: items });
});

export const addWishlist = asyncHandler(async (req: Request, res: Response) => {
  const { listingId } = (req.validated?.body ?? req.body) as { listingId: string };
  const user = await userService.addToWishlist(requireUser(req).id, listingId);
  sendResponse(res, { message: 'Added to wishlist', data: user.wishlist });
});

export const removeWishlist = asyncHandler(async (req: Request, res: Response) => {
  const user = await userService.removeFromWishlist(
    requireUser(req).id,
    req.params.listingId as string,
  );
  sendResponse(res, { message: 'Removed from wishlist', data: user.wishlist });
});
