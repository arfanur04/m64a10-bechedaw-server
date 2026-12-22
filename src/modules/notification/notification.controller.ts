import type { Request, Response } from 'express';
import { AppError } from '../../shared/AppError.js';
import { asyncHandler } from '../../shared/asyncHandler.js';
import { sendResponse } from '../../shared/sendResponse.js';
import * as notificationService from './notification.service.js';
import type { ListNotificationsQuery } from './notification.validation.js';

const requireUser = (req: Request) => {
  if (!req.user) throw AppError.unauthorized('Authentication required');
  return req.user;
};

export const listNotifications = asyncHandler(async (req: Request, res: Response) => {
  const query = (req.validated?.query ?? {}) as ListNotificationsQuery;
  const notifications = await notificationService.listForUser(
    requireUser(req).id,
    query.unread === 'true',
  );
  sendResponse(res, { message: 'Notifications retrieved', data: notifications });
});

export const unreadCount = asyncHandler(async (req: Request, res: Response) => {
  const count = await notificationService.unreadCount(requireUser(req).id);
  sendResponse(res, { message: 'Unread count retrieved', data: { count } });
});

export const markRead = asyncHandler(async (req: Request, res: Response) => {
  const notification = await notificationService.markRead(
    req.params.id as string,
    requireUser(req).id,
  );
  sendResponse(res, { message: 'Notification marked as read', data: notification });
});

export const markAllRead = asyncHandler(async (req: Request, res: Response) => {
  const updated = await notificationService.markAllRead(requireUser(req).id);
  sendResponse(res, { message: 'All notifications marked as read', data: { updated } });
});
