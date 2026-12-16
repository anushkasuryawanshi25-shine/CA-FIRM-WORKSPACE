import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/authorize.middleware.js';
import { csrfProtection } from '../../middleware/csrf.middleware.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  listStaffSchema,
  staffIdParamSchema,
  updateStaffProfileSchema,
} from './staff.validation.js';
import {
  getStaffByIdHandler,
  getStaffListHandler,
  updateStaffProfileHandler,
} from './staff.controller.js';

const router = Router();

router.use(requireAuth);

router.get('/', requireRole('ADMIN'), validate(listStaffSchema), asyncHandler(getStaffListHandler));
router.get('/:id', requireRole('ADMIN', 'STAFF'), validate(staffIdParamSchema), asyncHandler(getStaffByIdHandler));
router.patch(
  '/:id',
  requireRole('ADMIN'),
  csrfProtection,
  validate(updateStaffProfileSchema),
  asyncHandler(updateStaffProfileHandler)
);

export default router;
