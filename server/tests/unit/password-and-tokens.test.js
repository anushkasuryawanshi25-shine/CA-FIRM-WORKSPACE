import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import { env } from '../../src/config/env.js';
import { hashPassword, validatePasswordStrength, verifyPassword } from '../../src/utils/password.js';
import { signAccessToken, verifyAccessToken } from '../../src/utils/tokens.js';

describe('Password Policy & Token Security Utilities', () => {
  it('enforces password complexity and rejects passwords exceeding 72 UTF-8 bytes without truncation', async () => {
    const weak = validatePasswordStrength('short');
    expect(weak.valid).toBe(false);

    const tooLongAscii = 'Ab1!' + 'a'.repeat(69); // 73 bytes
    expect(Buffer.byteLength(tooLongAscii, 'utf8')).toBe(73);
    expect(validatePasswordStrength(tooLongAscii).valid).toBe(false);
    await expect(hashPassword(tooLongAscii)).rejects.toThrow(/72 bytes/);

    // Multi-byte UTF-8 characters (> 72 bytes even if <= 72 UTF-16 chars)
    const multiByte = 'Ab1!' + '€'.repeat(24); // 4 + 72 = 76 bytes
    expect(multiByte.length).toBe(28);
    expect(Buffer.byteLength(multiByte, 'utf8')).toBe(76);
    expect(validatePasswordStrength(multiByte).valid).toBe(false);

    const validPwd = 'FirmAdmin#2026!';
    const hash = await hashPassword(validPwd);
    expect(hash).toMatch(/^\$2[aby]\$/);
    expect(await verifyPassword(validPwd, hash)).toBe(true);
    expect(await verifyPassword(`${validPwd}${'x'.repeat(60)}`, hash)).toBe(false);
  });

  it('signs and verifies access JWT with strict issuer, audience, and HS256 algorithm', () => {
    const token = signAccessToken({
      userId: '11111111-1111-4111-8111-111111111111',
      role: 'ADMIN',
      sessionId: '22222222-2222-4222-8222-222222222222',
      jti: 'test-jti-123',
    });

    const decoded = verifyAccessToken(token);
    expect(decoded.sub).toBe('11111111-1111-4111-8111-111111111111');
    expect(decoded.role).toBe('ADMIN');
    expect(decoded.sid).toBe('22222222-2222-4222-8222-222222222222');
    expect(decoded.jti).toBe('test-jti-123');
    expect(decoded).not.toHaveProperty('email');
    expect(decoded).not.toHaveProperty('passwordHash');

    // Wrong issuer must be rejected
    const badIssuerToken = jwt.sign(
      { sub: 'u1', role: 'ADMIN', sid: 's1', jti: 'j1', type: 'access' },
      env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '5m', issuer: 'untrusted-issuer', audience: env.JWT_AUDIENCE }
    );
    expect(() => verifyAccessToken(badIssuerToken)).toThrow();

    // Wrong type must be rejected
    const wrongTypeToken = jwt.sign(
      { sub: 'u1', role: 'ADMIN', sid: 's1', jti: 'j1', type: 'refresh' },
      env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '5m', issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE }
    );
    expect(() => verifyAccessToken(wrongTypeToken)).toThrow();
  });
});
