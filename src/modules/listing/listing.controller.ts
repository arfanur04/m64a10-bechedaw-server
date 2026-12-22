import type { Request, Response } from 'express';
import { AppError } from '../../shared/AppError.js';
import { asyncHandler } from '../../shared/asyncHandler.js';
import { sendResponse } from '../../shared/sendResponse.js';
import * as listingService from './listing.service.js';
import type { CreateListingInput, ListingQuery, UpdateListingInput } from './listing.validation.js';

const requireUser = (req: Request) => {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user;
};

export const createListing = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  const input = (req.validated?.body ?? req.body) as CreateListingInput;
  const listing = await listingService.createListing(
    user.id,
    input,
    req.files as Express.Multer.File[] | undefined,
  );
  sendResponse(res, {
    statusCode: 201,
    message: 'Listing created (pending review)',
    data: listing,
  });
});

export const getMyListings = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await listingService.getMyListings(requireUser(req).id, req.query);
  sendResponse(res, { message: 'My listings retrieved', data, meta });
});

export const listListings = asyncHandler(async (req: Request, res: Response) => {
  const query = (req.validated?.query ?? req.query) as ListingQuery;
  const { data, meta } = await listingService.listPublicListings(query);
  sendResponse(res, { message: 'Listings retrieved', data, meta });
});

export const getFeatured = asyncHandler(async (req: Request, res: Response) => {
  const query = (req.validated?.query ?? {}) as ListingQuery;
  const { data, meta } = await listingService.listPublicListings({ ...query, featured: 'true' });
  sendResponse(res, { message: 'Featured listings retrieved', data, meta });
});

export const getListing = asyncHandler(async (req: Request, res: Response) => {
  const listing = await listingService.getPublicListing(req.params.id as string);
  sendResponse(res, { message: 'Listing retrieved', data: listing });
});

export const updateListing = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  const input = (req.validated?.body ?? req.body) as UpdateListingInput;
  const listing = await listingService.updateListing(
    req.params.id as string,
    user.id,
    input,
    req.files as Express.Multer.File[] | undefined,
  );
  sendResponse(res, { message: 'Listing updated', data: listing });
});

export const deleteListing = asyncHandler(async (req: Request, res: Response) => {
  await listingService.softDeleteListing(req.params.id as string, requireUser(req).id);
  sendResponse(res, { message: 'Listing deleted', data: {} });
});
