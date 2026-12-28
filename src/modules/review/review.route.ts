import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './review.controller.js';
import { createReviewSchema, updateReviewSchema } from './review.validation.js';

const router = Router();

router.get('/testimonials', controller.listTestimonials);
router.get('/seller/:sellerId', controller.listSellerReviews);

router.use(requireAuth);
router.get('/mine', controller.listMyReviews);
router.post('/', validate({ body: createReviewSchema }), controller.createReview);
router.patch('/:id', validate({ body: updateReviewSchema }), controller.updateReview);
router.delete('/:id', controller.deleteReview);

export default router;
