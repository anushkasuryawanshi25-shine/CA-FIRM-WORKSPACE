import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { prisma as defaultPrisma } from '../config/prisma.js';
import { hashPassword } from '../utils/password.js';
import { recordAuditEvent } from '../modules/audit/audit.service.js';
import { AppError } from '../utils/AppError.js';

const initAdminSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(150),
  email: z.string().trim().toLowerCase().email('Invalid email address').max(191),
  password: z.string().min(10).max(72),
});

/**
 * Atomically creates the very first ADMIN user if no ADMIN currently exists.
 * Uses Serializable transaction isolation to prevent concurrent duplicate initialization.
 */
export async function createInitialAdmin(input, prismaClient = defaultPrisma) {
  const parsed = initAdminSchema.safeParse(input);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || 'Invalid admin initialization input';
    throw new AppError(400, 'VALIDATION_ERROR', firstIssue);
  }

  const { fullName, email } = parsed.data;
  const passwordHash = await hashPassword(parsed.data.password);

  return prismaClient.$transaction(
    async (tx) => {
      const existingAdminCount = await tx.user.count({
        where: { role: 'ADMIN' },
      });

      if (existingAdminCount > 0) {
        throw new AppError(
          409,
          'ADMIN_ALREADY_EXISTS',
          'An ADMIN account already exists. Initial admin setup can only be run once.'
        );
      }

      const existingEmail = await tx.user.findUnique({
        where: { email },
        select: { id: true },
      });

      if (existingEmail) {
        throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
      }

      const admin = await tx.user.create({
        data: {
          fullName,
          email,
          passwordHash,
          role: 'ADMIN',
          status: 'ACTIVE',
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
          status: true,
          createdAt: true,
        },
      });

      await recordAuditEvent({
        actorUserId: admin.id,
        actorRole: admin.role,
        action: 'INITIAL_ADMIN_CREATED',
        entityType: 'User',
        entityId: admin.id,
        metadata: {
          method: 'CLI_INIT',
          email: admin.email,
        },
        tx,
      });

      return admin;
    },
    { isolationLevel: 'Serializable' }
  );
}

function promptQuestion(rl, query) {
  return new Promise((resolve) => rl.question(query, resolve));
}

function promptHidden(query) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(
        new Error(
          'Interactive hidden input requires a TTY. Provide ADMIN_INIT_NAME, ADMIN_INIT_EMAIL, and ADMIN_INIT_PASSWORD via environment variables.'
        )
      );
      return;
    }

    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(query);

    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';
    const onData = (char) => {
      if (char === '\r' || char === '\n' || char === '\u0004') {
        stdin.setRawMode(Boolean(wasRaw));
        stdin.pause();
        stdin.removeListener('data', onData);
        stdout.write('\n');
        resolve(value);
        return;
      }
      if (char === '\u0003') {
        stdin.setRawMode(Boolean(wasRaw));
        stdin.pause();
        stdin.removeListener('data', onData);
        stdout.write('\n');
        reject(new Error('Initialization cancelled by user'));
        return;
      }
      if (char === '\u007f' || char === '\b') {
        if (value.length > 0) {
          value = value.slice(0, -1);
          stdout.write('\b \b');
        }
        return;
      }
      value += char;
      stdout.write('*');
    };

    stdin.on('data', onData);
  });
}

async function runCli() {
  let fullName = process.env.ADMIN_INIT_NAME?.trim() || '';
  let email = process.env.ADMIN_INIT_EMAIL?.trim() || '';
  let password = process.env.ADMIN_INIT_PASSWORD || '';

  if (!fullName || !email || !password) {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      if (!fullName) {
        fullName = (await promptQuestion(rl, 'Initial Admin Full Name: ')).trim();
      }
      if (!email) {
        email = (await promptQuestion(rl, 'Initial Admin Email: ')).trim();
      }
    } finally {
      rl.close();
    }

    if (!password) {
      password = await promptHidden('Initial Admin Password (min 10 chars, <= 72 bytes, mixed + special): ');
      const confirm = await promptHidden('Confirm Password: ');
      if (password !== confirm) {
        throw new AppError(400, 'PASSWORD_MISMATCH', 'Passwords do not match.');
      }
    }
  }

  const admin = await createInitialAdmin({ fullName, email, password });
  console.log(`Initial ADMIN created successfully: ${admin.email} (id: ${admin.id})`);
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  runCli()
    .catch((error) => {
      console.error(`[init-admin] Failed: ${error?.message || 'Unknown error'}`);
      process.exitCode = 1;
    })
    .finally(async () => {
      await defaultPrisma.$disconnect();
    });
}
