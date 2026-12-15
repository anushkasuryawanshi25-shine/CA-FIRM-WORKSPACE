import { AppError } from '../utils/AppError.js';

/**
 * Enforces role-based access control on authenticated routes.
 * @param {...('ADMIN'|'STAFF'|'CLIENT')} allowedRoles
 */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to access this resource'));
    }
    return next();
  };
}
