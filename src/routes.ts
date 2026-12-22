import { Router } from 'express';
import { sendResponse } from './shared/sendResponse.js';
import userRouter from './modules/user/user.route.js';
import categoryRouter from './modules/category/category.route.js';
import sellerApplicationRouter from './modules/sellerApplication/sellerApplication.route.js';

const router = Router();

router.use('/users', userRouter);
router.use('/categories', categoryRouter);
router.use('/seller-applications', sellerApplicationRouter);

router.get('/health', (_req, res) => {
  sendResponse(res, { message: 'Bechedaw API is healthy', data: { status: 'ok' } });
});

export default router;
