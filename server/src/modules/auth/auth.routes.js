import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { csrfProtection } from '../../middleware/csrf.middleware.js';
import {
  authIpRateLimiter,
  loginAccountLimiter,
  recoveryIpRateLimiter,
} from '../../middleware/rateLimit.middleware.js';
import {
  activateAccountSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  tokenValidationQuerySchema,
} from './auth.validation.js';
import {
  activate,
  changePassword,
  checkActivationToken,
  checkResetToken,
  forgotPassword,
  getCsrfToken,
  getMe,
  login,
  logout,
  logoutAll,
  refresh,
  resetPassword,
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

router.get(
  '/activate/validate',
  recoveryIpRateLimiter,
  validate(tokenValidationQuerySchema),
  checkActivationToken
);

router.post(
  '/activate',
  recoveryIpRateLimiter,
  csrfProtection,
  validate(activateAccountSchema),
  activate
);

router.post(
  '/forgot-password',
  recoveryIpRateLimiter,
  csrfProtection,
  validate(forgotPasswordSchema),
  forgotPassword
);

router.get(
  '/reset-password/validate',
  recoveryIpRateLimiter,
  validate(tokenValidationQuerySchema),
  checkResetToken
);

router.post(
  '/reset-password',
  recoveryIpRateLimiter,
  csrfProtection,
  validate(resetPasswordSchema),
  resetPassword
);

export default router;
