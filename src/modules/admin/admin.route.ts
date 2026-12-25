import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { requireRole } from '../../middlewares/role.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './admin.controller.js';
import {
  adminListQuerySchema,
  banUserSchema,
  featuredSchema,
  listingStatusSchema,
  reviewApplicationSchema,
  setRoleSchema,
} from './admin.validation.js';

const router = Router();

router.use(requireAuth, requireRole('admin'));
const listValidate = validate({ query: adminListQuerySchema });

router.get('/users', listValidate, controller.listUsers);
router.get('/users/:id', controller.getUserDetail);
router.patch('/users/:id/ban', validate({ body: banUserSchema }), controller.banUser);
router.patch('/users/:id/role', validate({ body: setRoleSchema }), controller.setRole);

router.get('/seller-applications', listValidate, controller.listApplications);
router.patch(
  '/seller-applications/:id/review',
  validate({ body: reviewApplicationSchema }),
  controller.reviewApplication,
);
router.delete('/seller-applications/:id', controller.deleteApplication);

router.get('/listings', listValidate, controller.listListings);
router.patch(
  '/listings/:id/status',
  validate({ body: listingStatusSchema }),
  controller.setListingStatus,
);
router.patch('/listings/:id/featured', validate({ body: featuredSchema }), controller.setFeatured);
router.delete('/listings/:id', controller.removeListing);

router.get('/orders', listValidate, controller.listOrders);
router.get('/orders/:id', controller.getOrder);
router.post('/orders/:id/refund', controller.refundOrder);

router.get('/transactions', listValidate, controller.listTransactions);

router.get('/reviews', listValidate, controller.listReviews);
router.delete('/reviews/:id', controller.deleteReview);

export default router;
