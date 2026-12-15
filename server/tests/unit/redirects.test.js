import { describe, it, expect } from 'vitest';
import { getSafeRedirectPath } from '../../../client/src/lib/redirects.js';

describe('Post-Login Redirect Allowlist', () => {
  it('permits exact allowlisted internal destinations for matching roles', () => {
    expect(getSafeRedirectPath('/admin', 'ADMIN')).toBe('/admin');
    expect(getSafeRedirectPath('/system/diagnostics', 'ADMIN')).toBe('/system/diagnostics');
    expect(getSafeRedirectPath('/change-password', 'STAFF')).toBe('/change-password');
    expect(getSafeRedirectPath('/client', 'CLIENT')).toBe('/client');
  });

  it('blocks external URLs, protocol-relative URLs, backslash tricks, and cross-role paths', () => {
    expect(getSafeRedirectPath('https://evil.example/phish', 'ADMIN')).toBe('/admin');
    expect(getSafeRedirectPath('//evil.example', 'ADMIN')).toBe('/admin');
    expect(getSafeRedirectPath('/\\evil.example', 'STAFF')).toBe('/staff');
    expect(getSafeRedirectPath('/admin', 'CLIENT')).toBe('/client');
    expect(getSafeRedirectPath('/system/diagnostics', 'STAFF')).toBe('/staff');
    expect(getSafeRedirectPath('/unknown-route', 'ADMIN')).toBe('/admin');
    expect(getSafeRedirectPath(null, 'CLIENT')).toBe('/client');
  });
});
