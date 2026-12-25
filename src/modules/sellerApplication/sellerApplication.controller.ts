import type { Request, Response } from 'express';
import { AppError } from '../../shared/AppError.js';
import { asyncHandler } from '../../shared/asyncHandler.js';
import { sendResponse } from '../../shared/sendResponse.js';
import * as sellerApplicationService from './sellerApplication.service.js';
import type { CreateSellerApplicationInput } from './sellerApplication.validation.js';

const requireUser = (req: Request) => {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user;
};

export const apply = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  const input = (req.validated?.body ?? req.body) as CreateSellerApplicationInput;
  const application = await sellerApplicationService.applyForSeller(user.id, input, req.file);
  sendResponse(res, {
    statusCode: 201,
    message: 'Seller application submitted',
    data: application,
  });
});

export const getNidUrl = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  const data = await sellerApplicationService.getApplicationNidUrl(req.params.id as string, {
    id: user.id,
    role: user.role,
  });
  sendResponse(res, { message: 'NID document URL retrieved', data });
});

export const listMine = asyncHandler(async (req: Request, res: Response) => {
  const applications = await sellerApplicationService.listMine(requireUser(req).id);
  sendResponse(res, { message: 'Seller applications retrieved', data: applications });
});

export const cancel = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  const application = await sellerApplicationService.cancelApplication(
    req.params.id as string,
    user.id,
  );
  sendResponse(res, { message: 'Application cancelled', data: application });
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  const application = await sellerApplicationService.getApplication(req.params.id as string, {
    id: user.id,
    role: user.role,
  });
  sendResponse(res, { message: 'Seller application retrieved', data: application });
});
