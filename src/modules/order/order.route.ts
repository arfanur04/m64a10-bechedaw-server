import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './order.controller.js';
import { createOrderSchema, refundRequestSchema } from './order.validation.js';

const router = Router();

router.use(requireAuth);

router.post('/', validate({ body: createOrderSchema }), controller.createOrder);
router.get('/', controller.listOrders);
router.get('/:id', controller.getOrder);
router.get('/:id/receipt', controller.getReceipt);
router.post('/:id/cancel', controller.cancelOrder);
router.post('/:id/ship', controller.shipOrder);
router.post('/:id/deliver', controller.deliverOrder);
router.post(
  '/:id/refund-request',
  validate({ body: refundRequestSchema }),
  controller.requestRefund,
);

export default router;
