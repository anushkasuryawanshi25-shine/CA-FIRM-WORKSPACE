import { Router } from 'express';
import { checkHealth, checkReadiness } from './health.controller.js';

const router = Router();

router.get('/', checkHealth);
router.get('/ready', checkReadiness);
router.get('/db', checkReadiness);

export default router;
