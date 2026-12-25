import type { Request, Response } from 'express';
import { AppError } from '../../shared/AppError.js';
import { asyncHandler } from '../../shared/asyncHandler.js';
import { sendResponse } from '../../shared/sendResponse.js';
import * as orderService from './order.service.js';
import type { CreateOrderInput } from './order.validation.js';

const requireUser = (req: Request) => {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user;
};

export const createOrder = asyncHandler(async (req: Request, res: Response) => {
  const input = (req.validated?.body ?? req.body) as CreateOrderInput;
  const order = await orderService.createOrderWithReservation(requireUser(req).id, input);
  sendResponse(res, { statusCode: 201, message: 'Order created', data: order });
});

export const listOrders = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  const scope = req.query.scope === 'seller' ? 'seller' : 'buyer';
  if (scope === 'seller' && !(user.role === 'seller' && user.sellerStatus === 'approved')) {
    throw AppError.forbidden('Seller orders require an approved seller account');
  }
  const { data, meta } = await orderService.listOrdersForUser(user.id, scope, req.query);
  sendResponse(res, { message: 'Orders retrieved', data, meta });
});

export const getOrder = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  const order = await orderService.getOrderForUser(
    req.params.id as string,
    user.id,
    user.role === 'admin',
  );
  sendResponse(res, { message: 'Order retrieved', data: order });
});

export const cancelOrder = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  const order = await orderService.cancelOrder(
    req.params.id as string,
    user.id,
    user.role === 'admin',
  );
  sendResponse(res, { message: 'Order cancelled', data: order });
});

export const shipOrder = asyncHandler(async (req: Request, res: Response) => {
  const order = await orderService.shipOrder(req.params.id as string, requireUser(req).id);
  sendResponse(res, { message: 'Order marked as shipped', data: order });
});

export const deliverOrder = asyncHandler(async (req: Request, res: Response) => {
  const order = await orderService.deliverOrder(req.params.id as string, requireUser(req).id);
  sendResponse(res, { message: 'Delivery confirmed', data: order });
});

export const requestRefund = asyncHandler(async (req: Request, res: Response) => {
  const { reason } = (req.validated?.body ?? {}) as { reason?: string };
  const order = await orderService.requestRefund(
    req.params.id as string,
    requireUser(req).id,
    reason,
  );
  sendResponse(res, { message: 'Refund requested', data: order });
});

export const getReceipt = asyncHandler(async (req: Request, res: Response) => {
  const user = requireUser(req);
  const receipt = await orderService.getReceipt(
    req.params.id as string,
    user.id,
    user.role === 'admin',
  );
  sendResponse(res, { message: 'Receipt retrieved', data: receipt });
});
