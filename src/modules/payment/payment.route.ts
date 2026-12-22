import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './payment.controller.js';
import { checkoutSchema } from './payment.validation.js';

const router = Router();

// Public: Stripe redirects the browser here (no auth header available).
router.get('/callback', controller.paymentCallback);

router.use(requireAuth);
router.post('/checkout', validate({ body: checkoutSchema }), controller.createCheckout);
router.get('/order/:orderId', controller.getPaymentForOrder);

export default router;
