import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';

export function getLivenessStatus() {
  return {
    status: 'ok',
    service: 'ca-firm-server',
    environment: env.NODE_ENV,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  };
}

export async function getReadinessStatus() {
  if (!env.hasDatabaseUrl) {
    return {
      ready: false,
      status: 'degraded',
      database: 'unconfigured',
      message: 'DATABASE_URL is not configured in server/.env',
      timestamp: new Date().toISOString(),
    };
  }

  const startedAt = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return {
      ready: true,
      status: 'ready',
      database: 'connected',
      latencyMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    const sanitizedMessage = (error?.message || 'Database connection check failed').replace(
      /mysql:\/\/[^@\s]+@/gi,
      'mysql://***@'
    );
    return {
      ready: false,
      status: 'degraded',
      database: 'disconnected',
      message: env.isProduction ? 'Unable to connect to MySQL database' : sanitizedMessage,
      timestamp: new Date().toISOString(),
    };
  }
}
