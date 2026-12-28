import { Router } from 'express';
import { assistantRateLimiter } from '../../middlewares/rateLimit.js';
import { validate } from '../../middlewares/validate.js';
import { chatController, suggestionsController } from './assistant.controller.js';
import { chatSchema } from './assistant.validation.js';

const router = Router();

router.get('/suggestions', suggestionsController);
router.post('/chat', assistantRateLimiter, validate({ body: chatSchema }), chatController);

export default router;
