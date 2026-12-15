import { env } from '../config/env.js';
import { prisma } from '../config/prisma.js';
import { AppError } from '../utils/AppError.js';
import { verifyAccessToken } from '../utils/tokens.js';

/**
 * Enforces valid access JWT cookie, active DB AuthSession, and ACTIVE user status.
 */
export async function requireAuth(req, _res, next) {
  try {
    const token = req.cookies?.[env.AUTH_COOKIE_NAME];
    if (!token || typeof token !== 'string') {
      return next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch (error) {
      if (error?.name === 'TokenExpiredError') {
        return next(new AppError(401, 'ACCESS_TOKEN_EXPIRED', 'Access token has expired'));
      }
      return next(new AppError(401, 'INVALID_TOKEN', 'Invalid authentication token'));
    }

    const session = await prisma.authSession.findUnique({
      where: { id: payload.sid },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
            role: true,
            status: true,
            lastLoginAt: true,
          },
        },
      },
    });

    if (!session || session.userId !== payload.sub || session.jti !== payload.jti) {
      return next(new AppError(401, 'INVALID_SESSION', 'Session is invalid or superseded'));
    }

    if (session.revokedAt !== null) {
      return next(new AppError(401, 'SESSION_REVOKED', 'Session has been revoked'));
    }

    if (session.expiresAt <= new Date()) {
      return next(new AppError(401, 'SESSION_EXPIRED', 'Session has expired'));
    }

    if (!session.user || session.user.status !== 'ACTIVE') {
      return next(new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active'));
    }

    req.user = session.user;
    req.authSession = {
      id: session.id,
      jti: session.jti,
      expiresAt: session.expiresAt,
    };

    return next();
  } catch (error) {
    return next(error);
  }
}
