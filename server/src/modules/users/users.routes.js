import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/authorize.middleware.js';
import { csrfProtection } from '../../middleware/csrf.middleware.js';
import { validate } from '../../middleware/validate.js';
import {
  createUserSchema,
  listUsersSchema,
  updateUserSchema,
  updateUserStatusSchema,
  userIdParamSchema,
} from './users.validation.js';
import {
  createUser,
  getUser,
  getUsers,
  resendActivation,
  updateUser,
  updateUserStatus,
} from './users.controller.js';

const router = Router();

router.use(requireAuth, requireRole('ADMIN'));

router.get('/', validate(listUsersSchema), getUsers);
router.post('/', csrfProtection, validate(createUserSchema), createUser);
router.get('/:id', validate(userIdParamSchema), getUser);
router.patch('/:id', csrfProtection, validate(updateUserSchema), updateUser);
router.patch('/:id/status', csrfProtection, validate(updateUserStatusSchema), updateUserStatus);
router.post('/:id/resend-activation', csrfProtection, validate(userIdParamSchema), resendActivation);

export default router;
