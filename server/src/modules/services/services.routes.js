import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/authorize.middleware.js';
import { csrfProtection } from '../../middleware/csrf.middleware.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createServiceSchema,
  listServicesSchema,
  serviceIdParamSchema,
  updateServiceSchema,
} from './services.validation.js';
import {
  createServiceHandler,
  getServiceByIdHandler,
  getServicesHandler,
  updateServiceHandler,
} from './services.controller.js';
import { nestedServiceEnrollmentsRouter } from '../clientServices/clientServices.routes.js';

const router = Router();

router.use(requireAuth);

router.get('/', requireRole('ADMIN', 'STAFF'), validate(listServicesSchema), asyncHandler(getServicesHandler));
router.post('/', requireRole('ADMIN'), csrfProtection, validate(createServiceSchema), asyncHandler(createServiceHandler));
router.use('/:serviceId/enrollments', nestedServiceEnrollmentsRouter);
router.get('/:id', requireRole('ADMIN', 'STAFF'), validate(serviceIdParamSchema), asyncHandler(getServiceByIdHandler));
router.patch(
  '/:id',
  requireRole('ADMIN'),
  csrfProtection,
  validate(updateServiceSchema),
  asyncHandler(updateServiceHandler)
);

export default router;
