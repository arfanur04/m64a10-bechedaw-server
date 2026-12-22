import type { Request, Response } from 'express';
import { asyncHandler } from '../../shared/asyncHandler.js';
import { sendResponse } from '../../shared/sendResponse.js';
import { chat } from './assistant.service.js';
import type { ChatInput } from './assistant.validation.js';

/**
 * POST /assistant/chat — public (guests welcome), rate-limited by route.
 * Only active listings' safe fields are ever sent to Gemini; the reply is
 * returned together with the matched listing ids. Gemini failures degrade
 * to a friendly listing summary instead of an error.
 */
export const chatController = asyncHandler(async (req: Request, res: Response) => {
  const { message } = (req.validated?.body ?? req.body) as ChatInput;
  const data = await chat(message);
  sendResponse(res, { message: 'Assistant reply', data });
});
