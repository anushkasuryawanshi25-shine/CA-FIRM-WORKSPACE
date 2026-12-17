import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/authorize.middleware.js';
import { csrfProtection } from '../../middleware/csrf.middleware.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createTaskSchema,
  listClientTasksSchema,
  listFilingTasksSchema,
  listTasksSchema,
  taskIdParamSchema,
  transitionTaskSchema,
  updateTaskSchema,
} from './tasks.validation.js';
import {
  createTaskHandler,
  getClientTasksHandler,
  getFilingTasksHandler,
  getTaskByIdHandler,
  getTaskHistoryHandler,
  getTasksHandler,
  transitionTaskHandler,
  updateTaskMetadataHandler,
} from './tasks.controller.js';

// Mounted at /api/v1/tasks (strictly internal ADMIN | STAFF; CLIENT always rejected 403)
const router = Router();
router.use(requireAuth);

router.get(
  '/',
  requireRole('ADMIN', 'STAFF'),
  validate(listTasksSchema),
  asyncHandler(getTasksHandler)
);

router.post(
  '/',
  requireRole('ADMIN', 'STAFF'),
  csrfProtection,
  validate(createTaskSchema),
  asyncHandler(createTaskHandler)
);

router.get(
  '/:id',
  requireRole('ADMIN', 'STAFF'),
  validate(taskIdParamSchema),
  asyncHandler(getTaskByIdHandler)
);

router.patch(
  '/:id',
  requireRole('ADMIN', 'STAFF'),
  csrfProtection,
  validate(updateTaskSchema),
  asyncHandler(updateTaskMetadataHandler)
);

router.post(
  '/:id/transition',
  requireRole('ADMIN', 'STAFF'),
  csrfProtection,
  validate(transitionTaskSchema),
  asyncHandler(transitionTaskHandler)
);

router.get(
  '/:id/history',
  requireRole('ADMIN', 'STAFF'),
  validate(taskIdParamSchema),
  asyncHandler(getTaskHistoryHandler)
);

export default router;

// Sub-router mounted at /api/v1/filings/:filingId/tasks
export const nestedFilingTasksRouter = Router({ mergeParams: true });
nestedFilingTasksRouter.use(requireAuth);

nestedFilingTasksRouter.get(
  '/',
  requireRole('ADMIN', 'STAFF'),
  validate(listFilingTasksSchema),
  asyncHandler(getFilingTasksHandler)
);

// Sub-router mounted at /api/v1/clients/:clientId/tasks
export const nestedClientTasksRouter = Router({ mergeParams: true });
nestedClientTasksRouter.use(requireAuth);

nestedClientTasksRouter.get(
  '/',
  requireRole('ADMIN', 'STAFF'),
  validate(listClientTasksSchema),
  asyncHandler(getClientTasksHandler)
);
