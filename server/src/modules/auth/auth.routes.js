import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { csrfProtection } from '../../middleware/csrf.middleware.js';
import { authIpRateLimiter, loginAccountLimiter } from '../../middleware/rateLimit.middleware.js';
import { changePasswordSchema, loginSchema } from './auth.validation.js';
import {
  changePassword,
  getCsrfToken,
  getMe,
  login,
  logout,
  logoutAll,
  refresh,
} from './auth.controller.js';

const router = Router();

router.get('/csrf-token', getCsrfToken);

router.post(
  '/login',
  authIpRateLimiter,
  csrfProtection,
  validate(loginSchema),
  loginAccountLimiter.middleware,
  login
);

router.post('/refresh', authIpRateLimiter, csrfProtection, refresh);

router.post('/logout', csrfProtection, logout);

router.post('/logout-all', csrfProtection, requireAuth, logoutAll);

router.get('/me', requireAuth, getMe);

router.post(
  '/change-password',
  authIpRateLimiter,
  csrfProtection,
  requireAuth,
  validate(changePasswordSchema),
  changePassword
);

router.patch(
  '/change-password',
  authIpRateLimiter,
  csrfProtection,
  requireAuth,
  validate(changePasswordSchema),
  changePassword
);

export default router;
