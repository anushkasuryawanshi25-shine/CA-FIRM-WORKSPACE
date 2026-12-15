import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  DATABASE_URL: z.string().optional(),
  TEST_DATABASE_URL: z.string().optional(),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  JWT_SECRET: z.string().default('dev-insecure-placeholder-change-in-env'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_ISSUER: z.string().min(1).default('ca-firm-workspace'),
  JWT_AUDIENCE: z.string().min(1).default('ca-firm-client'),
  COOKIE_SECRET: z.string().default('dev-insecure-cookie-placeholder-change-in-env'),
  CSRF_COOKIE_NAME: z.string().default('ca_csrf_token'),
  AUTH_COOKIE_NAME: z.string().default('ca_auth_token'),
  REFRESH_COOKIE_NAME: z.string().default('ca_refresh_token'),
  REFRESH_TOKEN_EXPIRES_IN_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  BCRYPT_WORK_FACTOR: z.coerce.number().int().min(10).max(14).default(12),
  ACTIVATION_TOKEN_EXPIRES_HOURS: z.coerce.number().int().min(1).max(168).default(48),
  RESET_TOKEN_EXPIRES_MINUTES: z.coerce.number().int().min(5).max(120).default(30),
  EMAIL_PROVIDER: z.enum(['none', 'smtp']).default('none'),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  EMAIL_FROM: z.string().optional().default(''),
  STORAGE_DIR: z.string().default('./storage'),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().int().positive().default(15),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const isPlaceholderSecret = (value) =>
  !value || value.length < 32 || value.includes('placeholder') || value.includes('replace-with');

if (parsed.data.NODE_ENV === 'production') {
  if (!parsed.data.DATABASE_URL?.trim()) {
    console.error('Invalid environment configuration: DATABASE_URL is required in production');
    process.exit(1);
  }
  if (isPlaceholderSecret(parsed.data.JWT_SECRET) || isPlaceholderSecret(parsed.data.COOKIE_SECRET)) {
    console.error(
      'Invalid environment configuration: strong unique JWT_SECRET and COOKIE_SECRET are required in production'
    );
    process.exit(1);
  }
}

const allowedOrigins = parsed.data.CORS_ORIGIN.split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const hasSmtpConfig =
  parsed.data.EMAIL_PROVIDER === 'smtp' &&
  Boolean(parsed.data.SMTP_HOST.trim()) &&
  Boolean(parsed.data.SMTP_USER.trim()) &&
  Boolean(parsed.data.SMTP_PASS.trim()) &&
  Boolean(parsed.data.EMAIL_FROM.trim());

export const env = {
  ...parsed.data,
  allowedOrigins,
  isProduction: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
  isDevelopment: parsed.data.NODE_ENV === 'development',
  hasDatabaseUrl: Boolean(parsed.data.DATABASE_URL && parsed.data.DATABASE_URL.trim().length > 0),
  hasStrongSecrets:
    !isPlaceholderSecret(parsed.data.JWT_SECRET) &&
    !isPlaceholderSecret(parsed.data.COOKIE_SECRET) &&
    parsed.data.JWT_SECRET !== parsed.data.COOKIE_SECRET,
  hasSmtpConfig,
  clientBaseUrl: parsed.data.CLIENT_URL.replace(/\/+$/, ''),
};
