import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './notification.controller.js';
import { listNotificationsQuerySchema } from './notification.validation.js';

const router = Router();

router.use(requireAuth);
router.get('/', validate({ query: listNotificationsQuerySchema }), controller.listNotifications);
router.get('/unread-count', controller.unreadCount);
router.patch('/:id/read', controller.markRead);
router.post('/read-all', controller.markAllRead);

export default router;
