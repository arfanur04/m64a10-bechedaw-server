import { Router } from 'express';
import { sendResponse } from './shared/sendResponse.js';
import userRouter from './modules/user/user.route.js';

const router = Router();

router.use('/users', userRouter);

router.get('/health', (_req, res) => {
  sendResponse(res, { message: 'Bechedaw API is healthy', data: { status: 'ok' } });
});

export default router;
