import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { requireApprovedSeller } from '../../middlewares/role.js';
import { uploadListingImages } from '../../middlewares/upload.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './listing.controller.js';
import {
  createListingSchema,
  listingQuerySchema,
  updateListingSchema,
} from './listing.validation.js';

const router = Router();

router.get('/', validate({ query: listingQuerySchema }), controller.listListings);
router.get('/featured', validate({ query: listingQuerySchema }), controller.getFeatured);
router.get('/mine', requireAuth, controller.getMyListings);
router.get('/:id', controller.getListing);

router.post(
  '/',
  requireAuth,
  requireApprovedSeller,
  uploadListingImages,
  validate({ body: createListingSchema }),
  controller.createListing,
);
router.patch(
  '/:id',
  requireAuth,
  requireApprovedSeller,
  uploadListingImages,
  validate({ body: updateListingSchema }),
  controller.updateListing,
);
router.delete('/:id', requireAuth, requireApprovedSeller, controller.deleteListing);

export default router;
