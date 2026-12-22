import type { Response } from 'express';
import type { PaginationMeta } from './pagination.js';

export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
  meta?: PaginationMeta;
}

export const sendResponse = <T>(
  res: Response,
  opts: { statusCode?: number; message: string; data: T; meta?: PaginationMeta },
): void => {
  const body: ApiEnvelope<T> = {
    success: true,
    message: opts.message,
    data: opts.data,
    ...(opts.meta ? { meta: opts.meta } : {}),
  };
  res.status(opts.statusCode ?? 200).json(body);
};
