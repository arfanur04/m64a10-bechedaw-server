import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { uploadCategoryImage } from '../../middlewares/upload.js';
import { requireRole } from '../../middlewares/role.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './category.controller.js';
import { createCategorySchema, updateCategorySchema } from './category.validation.js';

const router = Router();

router.get('/', controller.listCategories);
router.get('/:id', controller.getCategory);

router.use(requireAuth, requireRole('admin'));
router.post('/', uploadCategoryImage, validate({ body: createCategorySchema }), controller.createCategory);
router.patch('/:id', uploadCategoryImage, validate({ body: updateCategorySchema }), controller.updateCategory);
router.delete('/:id', controller.deleteCategory);

export default router;
