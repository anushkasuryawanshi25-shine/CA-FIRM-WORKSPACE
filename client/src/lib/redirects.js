export const ROLE_DEFAULT_HOME = Object.freeze({
  ADMIN: '/admin',
  STAFF: '/staff',
  CLIENT: '/client',
});

const ROLE_ALLOWED_DESTINATIONS = Object.freeze({
  ADMIN: new Set([
    '/admin',
    '/admin/clients',
    '/admin/services',
    '/admin/filings',
    '/admin/document-requests',
    '/admin/documents',
    '/admin/tasks',
    '/admin/staff',
    '/admin/users',
    '/change-password',
    '/system/diagnostics',
  ]),
  STAFF: new Set([
    '/staff',
    '/staff/clients',
    '/staff/services',
    '/staff/filings',
    '/staff/document-requests',
    '/staff/documents',
    '/staff/tasks',
    '/change-password',
  ]),
  CLIENT: new Set([
    '/client',
    '/client/profile',
    '/client/services',
    '/client/filings',
    '/client/document-requests',
    '/client/documents',
    '/change-password',
  ]),
});

/**
 * Resolves a safe internal post-login destination using an exact per-role allowlist.
 * Rejects external URLs, protocol-relative paths, backslashes, or unauthorized role routes.
 * @param {string|null|undefined} candidatePath
 * @param {'ADMIN'|'STAFF'|'CLIENT'} role
 * @returns {string}
 */
export function getSafeRedirectPath(candidatePath, role) {
  const fallback = ROLE_DEFAULT_HOME[role] || '/login';
  if (typeof candidatePath !== 'string') {
    return fallback;
  }

  const trimmed = candidatePath.trim();
  const allowedSet = ROLE_ALLOWED_DESTINATIONS[role];
  if (!allowedSet) {
    return fallback;
  }

  if (allowedSet.has(trimmed)) {
    return trimmed;
  }

  return fallback;
}
