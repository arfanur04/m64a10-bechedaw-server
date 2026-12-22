import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './user.controller.js';
import { onboardingSchema, updateProfileSchema, wishlistSchema } from './user.validation.js';

const router = Router();

router.use(requireAuth);

router.get('/me', controller.getMe);
router.patch('/me', validate({ body: updateProfileSchema }), controller.updateMe);
router.post('/onboarding', validate({ body: onboardingSchema }), controller.onboardSeller);
router.post('/wishlist', validate({ body: wishlistSchema }), controller.addWishlist);
router.delete('/wishlist/:listingId', controller.removeWishlist);

export default router;
