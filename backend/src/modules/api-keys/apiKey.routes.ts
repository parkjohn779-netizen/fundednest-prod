import { Router } from 'express';
import { ApiKeyController } from './apiKey.controller';
import { validate } from '../../common/middleware/validate';
import { requireAuth } from '../../common/middleware/auth';
import { createApiKeySchema, setWebhookSchema } from './apiKey.validation';

const router = Router();

// JWT-only, deliberately - an API key must never be usable to mint more API
// keys, so key management itself doesn't accept requireAuthOrApiKey.
router.post('/', requireAuth, validate(createApiKeySchema), ApiKeyController.create);
router.get('/', requireAuth, ApiKeyController.list);
router.delete('/:id', requireAuth, ApiKeyController.revoke);
router.patch('/:id/webhook', requireAuth, validate(setWebhookSchema), ApiKeyController.setWebhook);

export default router;
