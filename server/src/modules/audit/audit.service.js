import { prisma } from '../../config/prisma.js';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'confirmpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'csrftoken',
  'secret',
  'cookie',
  'authorization',
]);

function sanitizeMetadata(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 4) return '[TRUNCATED]';
  if (typeof value === 'string') {
    return value.length > 500 ? `${value.slice(0, 500)}...[TRUNCATED]` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizeMetadata(item, depth + 1));
  }
  if (typeof value === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        clean[k] = '[REDACTED]';
      } else {
        clean[k] = sanitizeMetadata(v, depth + 1);
      }
    }
    return clean;
  }
  return String(value);
}

/**
 * Records an immutable audit trail entry without ever persisting sensitive secrets.
 */
export async function recordAuditEvent({
  actorUserId = null,
  actorRole = null,
  action,
  entityType,
  entityId = null,
  clientId = null,
  ipAddress = null,
  userAgent = null,
  metadata = null,
  tx = null,
}) {
  const client = tx || prisma;
  const safeMetadata = metadata ? sanitizeMetadata(metadata) : undefined;
  const safeIp = ipAddress ? String(ipAddress).slice(0, 64) : null;
  const safeUa = userAgent ? String(userAgent).slice(0, 500) : null;

  try {
    return await client.auditLog.create({
      data: {
        actorUserId,
        actorRole,
        action,
        entityType,
        entityId,
        clientId,
        ipAddress: safeIp,
        userAgent: safeUa,
        metadata: safeMetadata,
      },
    });
  } catch (error) {
    // If called inside a caller's transaction, propagate so transaction consistency is preserved.
    if (tx) {
      throw error;
    }
    console.error('[AuditLog Error]', error?.message || 'Failed to record audit event');
    return null;
  }
}
