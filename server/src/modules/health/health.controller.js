import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { getLivenessStatus, getReadinessStatus } from './health.service.js';

export const checkHealth = asyncHandler(async (_req, res) => {
  const payload = getLivenessStatus();
  return sendSuccess(res, payload, 200);
});

export const checkReadiness = asyncHandler(async (_req, res) => {
  const readiness = await getReadinessStatus();
  const statusCode = readiness.ready ? 200 : 503;

  if (!readiness.ready) {
    return res.status(statusCode).json({
      success: false,
      data: readiness,
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: readiness.message,
      },
    });
  }

  return sendSuccess(res, readiness, 200);
});
