import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { requireRole } from '../../middlewares/role.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './user.controller.js';
import { onboardingSchema, updateProfileSchema, wishlistSchema } from './user.validation.js';
import { uploadAvatar as uploadAvatarMiddleware } from '../../middlewares/upload.js';

const router = Router();

router.use(requireAuth);

router.get('/me', controller.getMe);
router.patch('/me', validate({ body: updateProfileSchema }), controller.updateMe);
router.post('/me/avatar', uploadAvatarMiddleware, controller.uploadAvatar);
router.post('/onboarding', validate({ body: onboardingSchema }), controller.onboardSeller);
router.get('/wishlist', requireRole('user', 'seller'), controller.getMyWishlist);
router.post('/wishlist', requireRole('user', 'seller'), validate({ body: wishlistSchema }), controller.addWishlist);
router.delete('/wishlist/:listingId', requireRole('user', 'seller'), controller.removeWishlist);

export default router;
