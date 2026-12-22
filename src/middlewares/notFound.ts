import type { NextFunction, Request, Response } from 'express';

export const notFoundHandler = (req: Request, res: Response, _next: NextFunction): void => {
  void _next;
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
};
