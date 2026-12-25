import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { uploadNidDocument } from '../../middlewares/upload.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './sellerApplication.controller.js';
import { createSellerApplicationSchema } from './sellerApplication.validation.js';

const router = Router();

router.use(requireAuth);

router.post(
  '/',
  uploadNidDocument,
  validate({ body: createSellerApplicationSchema }),
  controller.apply,
);
router.get('/me', controller.listMine);
router.get('/:id/nid-url', controller.getNidUrl);
router.get('/:id', controller.getOne);
router.delete('/:id', controller.cancel);

export default router;
