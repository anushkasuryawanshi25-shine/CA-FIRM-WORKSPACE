import { z } from 'zod';
import { PASSWORD_MAX_BYTES, validatePasswordStrength } from '../../utils/password.js';

export const loginSchema = {
  body: z
    .object({
      email: z.string().trim().toLowerCase().email('Please enter a valid email address').max(191),
      password: z
        .string()
        .min(1, 'Password is required')
        .max(PASSWORD_MAX_BYTES, `Password must not exceed ${PASSWORD_MAX_BYTES} bytes`)
        .refine((val) => Buffer.byteLength(val, 'utf8') <= PASSWORD_MAX_BYTES, {
          message: `Password must not exceed ${PASSWORD_MAX_BYTES} bytes`,
        }),
    })
    .strict(),
};

export const changePasswordSchema = {
  body: z
    .object({
      currentPassword: z
        .string()
        .min(1, 'Current password is required')
        .max(PASSWORD_MAX_BYTES, `Password must not exceed ${PASSWORD_MAX_BYTES} bytes`)
        .refine((val) => Buffer.byteLength(val, 'utf8') <= PASSWORD_MAX_BYTES, {
          message: `Password must not exceed ${PASSWORD_MAX_BYTES} bytes`,
        }),
      newPassword: z
        .string()
        .min(10, 'New password must be at least 10 characters long')
        .max(PASSWORD_MAX_BYTES, `Password must not exceed ${PASSWORD_MAX_BYTES} bytes`)
        .superRefine((val, ctx) => {
          const check = validatePasswordStrength(val);
          if (!check.valid) {
            for (const msg of check.errors) {
              ctx.addIssue({ code: z.ZodIssueCode.custom, message: msg });
            }
          }
        }),
      confirmPassword: z.string().min(1, 'Password confirmation is required').max(PASSWORD_MAX_BYTES),
    })
    .strict()
    .refine((data) => data.newPassword === data.confirmPassword, {
      path: ['confirmPassword'],
      message: 'New password and confirmation do not match',
    }),
};
