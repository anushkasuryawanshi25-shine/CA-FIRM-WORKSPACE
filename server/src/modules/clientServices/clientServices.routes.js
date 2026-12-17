import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/authorize.middleware.js';
import { csrfProtection } from '../../middleware/csrf.middleware.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  clientServiceIdParamSchema,
  createClientServiceSchema,
  listClientEnrollmentsSchema,
  listGlobalEnrollmentsSchema,
  serviceEnrollmentsParamSchema,
  updateClientServiceSchema,
  updateClientServiceStatusSchema,
} from './clientServices.validation.js';
import {
  createClientEnrollmentHandler,
  getClientEnrollmentsHandler,
  getClientServiceByIdHandler,
  getGlobalEnrollmentsHandler,
  getServiceEnrollmentsHandler,
  updateClientServiceHandler,
  updateClientServiceStatusHandler,
} from './clientServices.controller.js';

// Mounted at /api/v1/client-services
const router = Router();
router.use(requireAuth);

router.get(
  '/',
  requireRole('ADMIN', 'STAFF'),
  validate(listGlobalEnrollmentsSchema),
  asyncHandler(getGlobalEnrollmentsHandler)
);

router.get(
  '/:id',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(clientServiceIdParamSchema),
  asyncHandler(getClientServiceByIdHandler)
);

router.patch(
  '/:id',
  requireRole('ADMIN'),
  csrfProtection,
  validate(updateClientServiceSchema),
  asyncHandler(updateClientServiceHandler)
);

router.patch(
  '/:id/status',
  requireRole('ADMIN'),
  csrfProtection,
  validate(updateClientServiceStatusSchema),
  asyncHandler(updateClientServiceStatusHandler)
);

export default router;

// Sub-router mounted at /api/v1/clients/:clientId/services
export const nestedClientServicesRouter = Router({ mergeParams: true });
nestedClientServicesRouter.use(requireAuth);

nestedClientServicesRouter.get(
  '/',
  requireRole('ADMIN', 'STAFF', 'CLIENT'),
  validate(listClientEnrollmentsSchema),
  asyncHandler(getClientEnrollmentsHandler)
);

nestedClientServicesRouter.post(
  '/',
  requireRole('ADMIN'),
  csrfProtection,
  validate(createClientServiceSchema),
  asyncHandler(createClientEnrollmentHandler)
);

// Sub-router mounted at /api/v1/services/:serviceId/enrollments
export const nestedServiceEnrollmentsRouter = Router({ mergeParams: true });
nestedServiceEnrollmentsRouter.use(requireAuth);

nestedServiceEnrollmentsRouter.get(
  '/',
  requireRole('ADMIN', 'STAFF'),
  validate({ params: serviceEnrollmentsParamSchema.params, query: listGlobalEnrollmentsSchema.query }),
  asyncHandler(getServiceEnrollmentsHandler)
);
