import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export function generateRandomToken(byteLength = 48) {
  return crypto.randomBytes(byteLength).toString('hex');
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function timingSafeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function parseDurationMs(expr, fallbackMs = 15 * 60 * 1000) {
  if (typeof expr === 'number' && Number.isFinite(expr)) {
    return expr * 1000;
  }
  const match = String(expr || '').trim().match(/^(\d+)(ms|s|m|h|d)$/i);
  if (!match) {
    return fallbackMs;
  }
  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return value * multipliers[unit];
}

export function signAccessToken({ userId, role, sessionId, jti }) {
  return jwt.sign(
    {
      sub: userId,
      role,
      sid: sessionId,
      jti,
      type: 'access',
    },
    env.JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
    }
  );
}

export function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.JWT_SECRET, {
    algorithms: ['HS256'],
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
  });

  if (
    !payload ||
    typeof payload !== 'object' ||
    payload.type !== 'access' ||
    !payload.sub ||
    !payload.sid ||
    !payload.jti ||
    !payload.role
  ) {
    throw new Error('Malformed access token payload');
  }

  return payload;
}
