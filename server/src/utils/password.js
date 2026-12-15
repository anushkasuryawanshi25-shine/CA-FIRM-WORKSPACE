import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { AppError } from './AppError.js';

export const PASSWORD_MAX_BYTES = 72;
export const PASSWORD_MIN_LENGTH = 10;

/**
 * Validates password complexity and enforces bcrypt's 72-byte UTF-8 ceiling
 * without silently truncating longer passwords.
 * @param {string} password
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validatePasswordStrength(password) {
  const errors = [];

  if (typeof password !== 'string' || password.length === 0) {
    return { valid: false, errors: ['Password is required'] };
  }

  if (password.trim() !== password) {
    errors.push('Password must not start or end with whitespace');
  }

  if (password.length < PASSWORD_MIN_LENGTH) {
    errors.push(`Password must be at least ${PASSWORD_MIN_LENGTH} characters long`);
  }

  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    errors.push(`Password must not exceed ${PASSWORD_MAX_BYTES} bytes`);
  }

  if (!/[A-Z]/.test(password)) {
    errors.push('Password must contain at least one uppercase letter');
  }

  if (!/[a-z]/.test(password)) {
    errors.push('Password must contain at least one lowercase letter');
  }

  if (!/[0-9]/.test(password)) {
    errors.push('Password must contain at least one number');
  }

  if (!/[^A-Za-z0-9]/.test(password)) {
    errors.push('Password must contain at least one special character');
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Hashes a validated password using bcryptjs with configured work factor.
 * @param {string} password
 * @returns {Promise<string>}
 */
export async function hashPassword(password) {
  const check = validatePasswordStrength(password);
  if (!check.valid) {
    throw new AppError(400, 'WEAK_PASSWORD', check.errors[0], check.errors);
  }
  return bcrypt.hash(password, env.BCRYPT_WORK_FACTOR);
}

/**
 * Verifies a password against a stored bcrypt hash while rejecting >72-byte inputs.
 * @param {string} password
 * @param {string} passwordHash
 * @returns {Promise<boolean>}
 */
export async function verifyPassword(password, passwordHash) {
  if (typeof password !== 'string' || typeof passwordHash !== 'string' || !passwordHash) {
    return false;
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    return false;
  }
  return bcrypt.compare(password, passwordHash);
}
