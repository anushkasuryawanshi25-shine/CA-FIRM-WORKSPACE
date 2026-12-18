import rateLimit from 'express-rate-limit';

function buildLimitHandler(code, message) {
  return (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code,
        message,
      },
    });
  };
}

/**
 * IP-based limiter for authentication endpoints (login, refresh, change-password).
 */
export const authIpRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: buildLimitHandler(
    'RATE_LIMIT_EXCEEDED',
    'Too many authentication requests from this IP. Please try again later.'
  ),
});

/**
 * Temporary sliding-window limiter scoped by normalized email + IP on failed/repeated logins.
 * Never permanently locks out an account to avoid denial-of-service abuse.
 */
export function createLoginAccountLimiter({ windowMs = 15 * 60 * 1000, maxAttempts = 8 } = {}) {
  const attempts = new Map();

  function pruneIfNeeded(now) {
    if (attempts.size > 5000) {
      for (const [key, entry] of attempts.entries()) {
        if (entry.resetAt <= now) {
          attempts.delete(key);
        }
      }
    }
  }

  function getKey(req) {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'unknown';
    const ip = req.ip || 'unknown';
    return `${ip}:${email}`;
  }

  return {
    middleware(req, res, next) {
      const now = Date.now();
      pruneIfNeeded(now);

      const key = getKey(req);
      const record = attempts.get(key);
      if (record && record.resetAt > now && record.count >= maxAttempts) {
        const retryAfterSec = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({
          success: false,
          error: {
            code: 'LOGIN_THROTTLED',
            message: 'Too many failed sign-in attempts. Please wait a few minutes before trying again.',
          },
        });
      }
      return next();
    },

    recordFailure(req) {
      const now = Date.now();
      const key = getKey(req);
      const existing = attempts.get(key);
      if (!existing || existing.resetAt <= now) {
        attempts.set(key, { count: 1, resetAt: now + windowMs });
      } else {
        existing.count += 1;
      }
    },

    reset(req) {
      attempts.delete(getKey(req));
    },

    clearAll() {
      attempts.clear();
    },
  };
}

export const loginAccountLimiter = createLoginAccountLimiter();

export const recoveryIpRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: buildLimitHandler(
    'RATE_LIMIT_EXCEEDED',
    'Too many account recovery or activation requests. Please try again later.'
  ),
});

export function createDocumentRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 60,
  code = 'UPLOAD_RATE_LIMIT_EXCEEDED',
  message = 'Too many document requests. Please wait a few minutes and try again.',
} = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => `${req.user?.id || 'anon'}:${req.ip || 'unknown'}`,
    handler: buildLimitHandler(code, message),
  });
}

export const documentUploadRateLimiter = createDocumentRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 60,
  code: 'UPLOAD_RATE_LIMIT_EXCEEDED',
  message: 'Too many document upload attempts. Please wait a few minutes and try again.',
});

export const documentDownloadRateLimiter = createDocumentRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 180,
  code: 'DOWNLOAD_RATE_LIMIT_EXCEEDED',
  message: 'Too many document download requests. Please wait a few minutes and try again.',
});
