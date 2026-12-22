import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { requireApprovedSeller, requireRole } from '../../middlewares/role.js';
import * as controller from './analytics.controller.js';

const router = Router();

router.use(requireAuth);
router.get('/buyer', controller.buyerAnalytics);
router.get('/seller', requireApprovedSeller, controller.sellerAnalytics);
router.get('/admin', requireRole('admin'), controller.adminAnalytics);

export default router;
