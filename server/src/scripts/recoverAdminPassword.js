import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { prisma as defaultPrisma } from '../config/prisma.js';
import { hashPassword } from '../utils/password.js';
import { AppError } from '../utils/AppError.js';
import { recordAuditEvent } from '../modules/audit/audit.service.js';
import { revokeUserSessions } from '../modules/auth/auth.service.js';
import { promptHidden, promptQuestion } from './cliPrompts.js';

const recoverAdminSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please enter a valid Admin email address').max(191),
  newPassword: z.string().min(10, 'Password must be at least 10 characters long').max(72),
});

function parseEmailFlag(argv = []) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--email=')) {
      return arg.slice('--email='.length).trim();
    }
    if (arg === '--email' && argv[i + 1]) {
      return argv[i + 1].trim();
    }
  }
  return '';
}

/**
 * Securely recovers an existing ACTIVE ADMIN account password without creating duplicates
 * or deleting unrelated records. Revokes all active sessions and pending password-reset tokens.
 *
 * @param {{ email: string, newPassword: string }} input
 * @param {import('@prisma/client').PrismaClient} [prismaClient]
 */
export async function recoverAdminPassword(input, prismaClient = defaultPrisma) {
  const parsed = recoverAdminSchema.safeParse(input);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || 'Invalid Admin password recovery input';
    throw new AppError(400, 'VALIDATION_ERROR', firstIssue);
  }

  const { email, newPassword } = parsed.data;
  const passwordHash = await hashPassword(newPassword);

  return prismaClient.$transaction(
    async (tx) => {
      const user = await tx.user.findUnique({
        where: { email },
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          status: true,
        },
      });

      if (!user) {
        throw new AppError(404, 'ADMIN_NOT_FOUND', 'No account found with that registered email address.');
      }

      if (user.role !== 'ADMIN') {
        throw new AppError(
          403,
          'NOT_ADMIN_ACCOUNT',
          'Local CLI recovery is restricted strictly to existing ADMIN accounts.'
        );
      }

      if (user.status !== 'ACTIVE') {
        throw new AppError(
          403,
          'ACCOUNT_INACTIVE',
          `Cannot recover password for ADMIN account in ${user.status} status.`
        );
      }

      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash },
      });

      const revokedSessionsCount = await revokeUserSessions(
        user.id,
        'ADMIN_CLI_PASSWORD_RECOVERY',
        tx,
        { actorRole: user.role }
      );

      const now = new Date();
      const revokedTokensResult = await tx.accountToken.updateMany({
        where: {
          userId: user.id,
          type: 'PASSWORD_RESET',
          usedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      const revokedResetTokensCount = revokedTokensResult?.count || 0;

      await recordAuditEvent({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'ADMIN_PASSWORD_RECOVERED_CLI',
        entityType: 'User',
        entityId: user.id,
        metadata: {
          mechanism: 'LOCAL_CLI',
          revokedSessionsCount,
          revokedResetTokensCount,
        },
        tx,
      });

      return {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        status: user.status,
        revokedSessionsCount,
        revokedResetTokensCount,
      };
    },
    { isolationLevel: 'Serializable' }
  );
}

async function runCli() {
  if (!process.stdin.isTTY) {
    throw new AppError(
      400,
      'TTY_REQUIRED',
      'Admin password recovery must be run interactively in a local TTY terminal.'
    );
  }

  let email = parseEmailFlag(process.argv.slice(2));
  if (!email) {
    email = (await promptQuestion('Registered Admin Email: ')).trim();
  }

  const newPassword = await promptHidden(
    'New Admin Password (min 10 chars, <= 72 bytes, mixed + special): ',
    'Admin password recovery cancelled by user'
  );
  const confirmPassword = await promptHidden(
    'Confirm New Admin Password: ',
    'Admin password recovery cancelled by user'
  );

  if (newPassword !== confirmPassword) {
    throw new AppError(400, 'PASSWORD_MISMATCH', 'Passwords do not match.');
  }

  const recovered = await recoverAdminPassword({ email, newPassword });
  console.log(
    `Admin password updated successfully for ${recovered.email} (id: ${recovered.id}). ` +
      `Revoked active sessions: ${recovered.revokedSessionsCount}; revoked reset tokens: ${recovered.revokedResetTokensCount}.`
  );
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  runCli()
    .catch((error) => {
      console.error(`[recover-admin-password] Failed: ${error?.message || 'Unknown error'}`);
      process.exitCode = 1;
    })
    .finally(async () => {
      await defaultPrisma.$disconnect();
    });
}
