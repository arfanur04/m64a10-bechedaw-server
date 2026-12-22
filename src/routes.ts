import { Router } from 'express';
import { sendResponse } from './shared/sendResponse.js';
import userRouter from './modules/user/user.route.js';
import categoryRouter from './modules/category/category.route.js';
import sellerApplicationRouter from './modules/sellerApplication/sellerApplication.route.js';
import listingRouter from './modules/listing/listing.route.js';
import orderRouter from './modules/order/order.route.js';
import paymentRouter from './modules/payment/payment.route.js';
import reviewRouter from './modules/review/review.route.js';
import notificationRouter from './modules/notification/notification.route.js';
import adminRouter from './modules/admin/admin.route.js';
import analyticsRouter from './modules/analytics/analytics.route.js';
import assistantRouter from './modules/assistant/assistant.route.js';

const router = Router();

router.use('/users', userRouter);
router.use('/categories', categoryRouter);
router.use('/seller-applications', sellerApplicationRouter);
router.use('/listings', listingRouter);
router.use('/orders', orderRouter);
router.use('/payments', paymentRouter);
router.use('/reviews', reviewRouter);
router.use('/notifications', notificationRouter);
router.use('/admin', adminRouter);
router.use('/analytics', analyticsRouter);
router.use('/assistant', assistantRouter);

router.get('/health', (_req, res) => {
  sendResponse(res, { message: 'Bechedaw API is healthy', data: { status: 'ok' } });
});

export default router;
