import { Router } from 'express';
import { sendResponse } from './shared/sendResponse.js';

const router = Router();

router.get('/health', (_req, res) => {
  sendResponse(res, { message: 'Bechedaw API is healthy', data: { status: 'ok' } });
});

export default router;
