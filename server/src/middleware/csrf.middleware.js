import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { timingSafeEqualStrings } from '../utils/tokens.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Double-submit cookie + custom header CSRF protection paired with Origin verification.
 */
export function csrfProtection(req, _res, next) {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    return next();
  }

  const origin = req.get('origin');
  if (origin && !env.allowedOrigins.includes(origin)) {
    return next(new AppError(403, 'CSRF_ORIGIN_DENIED', 'Request origin is not permitted'));
  }

  const cookieToken = req.cookies?.[env.CSRF_COOKIE_NAME];
  const headerToken = req.get('x-csrf-token');

  if (!cookieToken || !headerToken || !timingSafeEqualStrings(cookieToken, headerToken)) {
    return next(new AppError(403, 'CSRF_TOKEN_INVALID', 'Invalid or missing CSRF token'));
  }

  return next();
}
