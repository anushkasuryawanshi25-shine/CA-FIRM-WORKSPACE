import { env } from '../../config/env.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { generateRandomToken, parseDurationMs } from '../../utils/tokens.js';
import { loginAccountLimiter } from '../../middleware/rateLimit.middleware.js';
import {
  activateAccount,
  changeUserPassword,
  getCurrentUserProfile,
  loginUser,
  logoutAllSessions,
  logoutSession,
  refreshUserSession,
  requestPasswordReset,
  resetPasswordWithToken,
  validateActivationToken,
  validateResetToken,
} from './auth.service.js';

function getAccessCookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: parseDurationMs(env.JWT_ACCESS_EXPIRES_IN, 15 * 60 * 1000),
  };
}

function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: env.REFRESH_TOKEN_EXPIRES_IN_DAYS * 24 * 60 * 60 * 1000,
  };
}

function getCsrfCookieOptions() {
  return {
    httpOnly: false,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: 24 * 60 * 60 * 1000,
  };
}

function setAuthCookies(res, accessToken, rawRefreshToken, ensureCsrf = true) {
  res.cookie(env.AUTH_COOKIE_NAME, accessToken, getAccessCookieOptions());
  res.cookie(env.REFRESH_COOKIE_NAME, rawRefreshToken, getRefreshCookieOptions());
  if (ensureCsrf) {
    const csrfToken = generateRandomToken(32);
    res.cookie(env.CSRF_COOKIE_NAME, csrfToken, getCsrfCookieOptions());
  }
}

function clearAuthCookies(res) {
  res.clearCookie(env.AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/',
  });
  res.clearCookie(env.REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/api/v1/auth',
  });
}

export const getCsrfToken = asyncHandler(async (req, res) => {
  const existing = req.cookies?.[env.CSRF_COOKIE_NAME];
  const csrfToken = typeof existing === 'string' && existing.length >= 32 ? existing : generateRandomToken(32);
  res.cookie(env.CSRF_COOKIE_NAME, csrfToken, getCsrfCookieOptions());
  return sendSuccess(res, { csrfToken }, 200);
});

export const login = asyncHandler(async (req, res) => {
  try {
    const result = await loginUser({
      email: req.body.email,
      password: req.body.password,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    loginAccountLimiter.reset(req);
    setAuthCookies(res, result.accessToken, result.rawRefreshToken, true);

    return sendSuccess(
      res,
      {
        user: result.user,
      },
      200
    );
  } catch (error) {
    if (error?.statusCode === 401) {
      loginAccountLimiter.recordFailure(req);
    }
    throw error;
  }
});

export const refresh = asyncHandler(async (req, res) => {
  const rawRefreshToken = req.cookies?.[env.REFRESH_COOKIE_NAME];
  try {
    const result = await refreshUserSession({
      rawRefreshToken,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    setAuthCookies(res, result.accessToken, result.rawRefreshToken, true);
    return sendSuccess(res, { user: result.user }, 200);
  } catch (error) {
    clearAuthCookies(res);
    throw error;
  }
});

export const logout = asyncHandler(async (req, res) => {
  await logoutSession({
    rawRefreshToken: req.cookies?.[env.REFRESH_COOKIE_NAME],
    accessToken: req.cookies?.[env.AUTH_COOKIE_NAME],
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  clearAuthCookies(res);
  return sendSuccess(res, { message: 'Signed out successfully' }, 200);
});

export const logoutAll = asyncHandler(async (req, res) => {
  const result = await logoutAllSessions({
    userId: req.user.id,
    actorRole: req.user.role,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  clearAuthCookies(res);
  return sendSuccess(res, { message: 'All active sessions revoked', ...result }, 200);
});

export const getMe = asyncHandler(async (req, res) => {
  const user = await getCurrentUserProfile(req.user.id);
  return sendSuccess(res, { user }, 200);
});

export const changePassword = asyncHandler(async (req, res) => {
  const result = await changeUserPassword({
    userId: req.user.id,
    currentPassword: req.body.currentPassword,
    newPassword: req.body.newPassword,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  clearAuthCookies(res);
  return sendSuccess(
    res,
    {
      message: 'Password changed successfully. Please sign in again.',
      ...result,
    },
    200
  );
});

export const checkActivationToken = asyncHandler(async (req, res) => {
  const result = await validateActivationToken(req.query.token);
  return sendSuccess(res, result, 200);
});

export const activate = asyncHandler(async (req, res) => {
  const result = await activateAccount({
    rawToken: req.body.token,
    password: req.body.password,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(
    res,
    {
      message: 'Account activated successfully. You can now sign in.',
      ...result,
    },
    200
  );
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const result = await requestPasswordReset({
    email: req.body.email,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  return sendSuccess(res, result, 200);
});

export const checkResetToken = asyncHandler(async (req, res) => {
  const result = await validateResetToken(req.query.token);
  return sendSuccess(res, result, 200);
});

export const resetPassword = asyncHandler(async (req, res) => {
  const result = await resetPasswordWithToken({
    rawToken: req.body.token,
    newPassword: req.body.newPassword,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  clearAuthCookies(res);
  return sendSuccess(
    res,
    {
      message: 'Password reset successfully. Please sign in with your new password.',
      ...result,
    },
    200
  );
});
