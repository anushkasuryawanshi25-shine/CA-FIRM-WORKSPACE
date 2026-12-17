import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { isTransientMysqlLockError } from '../utils/prismaErrors.js';

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `Cannot ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
  }

  // Handle oversized request payloads before Zod validation
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({
      success: false,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds maximum allowed size',
      },
    });
  }

  // Handle malformed JSON payloads
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request payload',
      },
    });
  }

  // Handle Prisma unique / record-not-found errors safely
  if (err?.code === 'P2002') {
    return res.status(409).json({
      success: false,
      error: {
        code: 'CONFLICT',
        message: 'A record with the provided unique identifier already exists',
      },
    });
  }

  if (err?.code === 'P2025') {
    return res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Requested record was not found',
      },
    });
  }

  if (isTransientMysqlLockError(err)) {
    return res.status(409).json({
      success: false,
      error: {
        code: 'TRANSACTION_CONFLICT',
        message: 'A concurrent update conflict occurred. Please retry your request.',
      },
    });
  }

  if (!env.isTest) {
    console.error('[Unhandled Error]', err?.message || err);
  }

  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: env.isProduction ? 'An unexpected server error occurred' : err?.message || 'Internal server error',
    },
  });
}
