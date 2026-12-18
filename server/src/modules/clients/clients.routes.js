import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/authorize.middleware.js';
import { csrfProtection } from '../../middleware/csrf.middleware.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  clientAssignmentParamSchema,
  clientIdParamSchema,
  clientUserParamSchema,
  createClientAssignmentSchema,
  createClientSchema,
  linkClientUserSchema,
  listClientAssignmentsSchema,
  listClientsSchema,
  updateClientAssignmentSchema,
  updateClientSchema,
  updateClientStatusSchema,
  updateClientUserSchema,
} from './clients.validation.js';
import {
  assignStaffHandler,
  createClientHandler,
  getClientAssignmentsHandler,
  getClientByIdHandler,
  getClientPortalUsersHandler,
  getClientsHandler,
  getEligiblePortalUsersHandler,
  linkClientPortalUserHandler,
  removeClientAssignmentHandler,
  unlinkClientPortalUserHandler,
  updateClientAssignmentHandler,
  updateClientHandler,
  updateClientPortalUserHandler,
  updateClientStatusHandler,
} from './clients.controller.js';
import { nestedClientServicesRouter } from '../clientServices/clientServices.routes.js';
import { nestedClientFilingsRouter } from '../filings/filings.routes.js';
import { nestedClientTasksRouter } from '../tasks/tasks.routes.js';
import { nestedClientDocumentRequestsRouter } from '../documentRequests/documentRequests.routes.js';
import { nestedClientDocumentsRouter } from '../documents/documents.routes.js';

const router = Router();

router.use(requireAuth);

// Role-scoped list and detail endpoints (ADMIN: all | STAFF: assigned | CLIENT: own)
router.get('/', requireRole('ADMIN', 'STAFF', 'CLIENT'), validate(listClientsSchema), asyncHandler(getClientsHandler));
router.post('/', requireRole('ADMIN'), csrfProtection, validate(createClientSchema), asyncHandler(createClientHandler));

router.get('/:id', requireRole('ADMIN', 'STAFF', 'CLIENT'), validate(clientIdParamSchema), asyncHandler(getClientByIdHandler));
router.patch('/:id', requireRole('ADMIN'), csrfProtection, validate(updateClientSchema), asyncHandler(updateClientHandler));
router.patch('/:id/status', requireRole('ADMIN'), csrfProtection, validate(updateClientStatusSchema), asyncHandler(updateClientStatusHandler));

// Client portal account mappings
router.get('/:id/users', requireRole('ADMIN', 'STAFF'), validate(clientIdParamSchema), asyncHandler(getClientPortalUsersHandler));
router.get('/:id/eligible-users', requireRole('ADMIN'), validate(clientIdParamSchema), asyncHandler(getEligiblePortalUsersHandler));
router.post('/:id/users', requireRole('ADMIN'), csrfProtection, validate(linkClientUserSchema), asyncHandler(linkClientPortalUserHandler));
router.patch(
  '/:id/users/:clientUserId',
  requireRole('ADMIN'),
  csrfProtection,
  validate(updateClientUserSchema),
  asyncHandler(updateClientPortalUserHandler)
);
router.delete(
  '/:id/users/:clientUserId',
  requireRole('ADMIN'),
  csrfProtection,
  validate(clientUserParamSchema),
  asyncHandler(unlinkClientPortalUserHandler)
);

// Client staff assignments
router.get(
  '/:id/assignments',
  requireRole('ADMIN', 'STAFF'),
  validate(listClientAssignmentsSchema),
  asyncHandler(getClientAssignmentsHandler)
);
router.post(
  '/:id/assignments',
  requireRole('ADMIN'),
  csrfProtection,
  validate(createClientAssignmentSchema),
  asyncHandler(assignStaffHandler)
);
router.patch(
  '/:id/assignments/:assignmentId',
  requireRole('ADMIN'),
  csrfProtection,
  validate(updateClientAssignmentSchema),
  asyncHandler(updateClientAssignmentHandler)
);
router.delete(
  '/:id/assignments/:assignmentId',
  requireRole('ADMIN'),
  csrfProtection,
  validate(clientAssignmentParamSchema),
  asyncHandler(removeClientAssignmentHandler)
);

// Client-service enrollments (Phase 3B Batch 2)
router.use('/:clientId/services', nestedClientServicesRouter);

// Client-wise filing management (Phase 3B Batch 3)
router.use('/:clientId/filings', nestedClientFilingsRouter);

// Client-wise task management (Phase 3B Batch 4)
router.use('/:clientId/tasks', nestedClientTasksRouter);

// Client-wise document requests (Phase 4A)
router.use('/:clientId/document-requests', nestedClientDocumentRequestsRouter);

// Client-wise documents (Phase 4BCD)
router.use('/:clientId/documents', nestedClientDocumentsRouter);

export default router;
