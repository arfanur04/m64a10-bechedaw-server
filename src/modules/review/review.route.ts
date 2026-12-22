import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './review.controller.js';
import { createReviewSchema } from './review.validation.js';

const router = Router();

router.get('/testimonials', controller.listTestimonials);
router.get('/seller/:sellerId', controller.listSellerReviews);

router.use(requireAuth);
router.post('/', validate({ body: createReviewSchema }), controller.createReview);
router.delete('/:id', controller.deleteReview);

export default router;
