import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { corsOptions } from './config/cors.js';
import { env } from './config/env.js';
import healthRoutes from './modules/health/health.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import { requireAuth } from './middleware/auth.middleware.js';
import { requireRole } from './middleware/authorize.middleware.js';
import { getLivenessStatus, getReadinessStatus } from './modules/health/health.service.js';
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

  // Authentication & session endpoints
  app.use('/api/v1/auth', authRoutes);

  // Admin-protected system diagnostics endpoint (for authenticated ADMIN diagnostics view)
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

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
