import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { corsOptions } from './config/cors.js';
import { env } from './config/env.js';
import healthRoutes from './modules/health/health.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import usersRoutes from './modules/users/users.routes.js';
import clientsRoutes from './modules/clients/clients.routes.js';
import staffRoutes from './modules/staff/staff.routes.js';
import servicesRoutes from './modules/services/services.routes.js';
import checklistsRoutes from './modules/checklists/checklists.routes.js';
import clientServicesRoutes from './modules/clientServices/clientServices.routes.js';
import filingsRoutes from './modules/filings/filings.routes.js';
import tasksRoutes from './modules/tasks/tasks.routes.js';
import documentRequestsRoutes from './modules/documentRequests/documentRequests.routes.js';
import documentsRoutes, { requestItemDocumentsRouter } from './modules/documents/documents.routes.js';
import { requireAuth } from './middleware/auth.middleware.js';
import { requireRole } from './middleware/authorize.middleware.js';
import { csrfProtection } from './middleware/csrf.middleware.js';
import { getLivenessStatus, getReadinessStatus } from './modules/health/health.service.js';
import {
  clearDevOutboxMessages,
  getDevOutboxMessages,
} from './modules/notifications/delivery.service.js';
import { asyncHandler } from './utils/asyncHandler.js';
import { sendSuccess } from './utils/apiResponse.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors(corsOptions));
  // Strict JSON/URL-encoded limits before Zod validation (carry-forward Zod DoS mitigation)
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser(env.COOKIE_SECRET));

  // Public health & DB readiness endpoints
  app.use('/api/v1/health', healthRoutes);

  // Authentication, activation & recovery endpoints
  app.use('/api/v1/auth', authRoutes);

  // Admin-only user provisioning & account management endpoints
  app.use('/api/v1/users', usersRoutes);

  // Client management, portal account mapping & staff assignment endpoints
  app.use('/api/v1/clients', clientsRoutes);

  // Staff profile & assignment directory endpoints
  app.use('/api/v1/staff', staffRoutes);

  // Service catalog & checklist template endpoints (Phase 3B Batch 1)
  app.use('/api/v1/services', servicesRoutes);
  app.use('/api/v1/checklists', checklistsRoutes);

  // Client-service enrollment endpoints (Phase 3B Batch 2)
  app.use('/api/v1/client-services', clientServicesRoutes);

  // Filing management endpoints (Phase 3B Batch 3)
  app.use('/api/v1/filings', filingsRoutes);

  // Task management endpoints (Phase 3B Batch 4)
  app.use('/api/v1/tasks', tasksRoutes);

  // Document requests & requirements endpoints (Phase 4A)
  app.use('/api/v1/document-requests', documentRequestsRoutes);

  // Document uploads, verification & vault endpoints (Phase 4BCD)
  app.use('/api/v1/request-items', requestItemDocumentsRouter);
  app.use('/api/v1/documents', documentsRoutes);

  // Admin-protected system diagnostics endpoint
  app.get(
    '/api/v1/system/diagnostics',
    requireAuth,
    requireRole('ADMIN'),
    asyncHandler(async (_req, res) => {
      const liveness = getLivenessStatus();
      const readiness = await getReadinessStatus();
      return sendSuccess(res, { liveness, readiness }, 200);
    })
  );

  // Development-only Admin-secured delivery outbox when no SMTP provider is configured
  if (env.isDevelopment && !env.hasSmtpConfig) {
    app.get('/api/v1/dev/outbox', requireAuth, requireRole('ADMIN'), (_req, res) => {
      return sendSuccess(
        res,
        {
          deliveryMode: 'DEV_OUTBOX',
          emailProviderConfigured: false,
          messages: getDevOutboxMessages(),
        },
        200
      );
    });

    app.delete('/api/v1/dev/outbox', csrfProtection, requireAuth, requireRole('ADMIN'), (_req, res) => {
      clearDevOutboxMessages();
      return sendSuccess(res, { cleared: true }, 200);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
