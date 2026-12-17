/**
 * Detects genuine Prisma/MySQL transient concurrency lock conflicts:
 * - P2034: Prisma interactive transaction write conflict / deadlock
 * - P2010: Raw SQL error strictly matching MySQL error 1213 (Deadlock) or 1205 (Lock wait timeout)
 *
 * Intentionally does NOT match unrelated P2010 SQL syntax, constraint, or permission errors.
 */
export function isTransientMysqlLockError(error) {
  if (!error) return false;
  if (error.code === 'P2034') return true;
  if (error.code !== 'P2010') return false;

  const metaCode = String(error?.meta?.code ?? error?.meta?.errno ?? '');
  if (metaCode === '1213' || metaCode === '1205') return true;

  const rawMsg = String(error?.meta?.message || error?.message || '');
  return /\b(1213|1205)\b|Deadlock found when trying to get lock|Lock wait timeout exceeded/i.test(rawMsg);
}
