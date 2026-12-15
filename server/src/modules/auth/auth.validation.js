import { z } from 'zod';
import { PASSWORD_MAX_BYTES, validatePasswordStrength } from '../../utils/password.js';

function strongPasswordField(label = 'Password') {
  return z
    .string()
    .min(10, `${label} must be at least 10 characters long`)
    .max(PASSWORD_MAX_BYTES, `${label} must not exceed ${PASSWORD_MAX_BYTES} bytes`)
    .superRefine((val, ctx) => {
      const check = validatePasswordStrength(val);
      if (!check.valid) {
        for (const msg of check.errors) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: msg });
        }
      }
    });
}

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
      newPassword: strongPasswordField('New password'),
      confirmPassword: z.string().min(1, 'Password confirmation is required').max(PASSWORD_MAX_BYTES),
    })
    .strict()
    .refine((data) => data.newPassword === data.confirmPassword, {
      path: ['confirmPassword'],
      message: 'New password and confirmation do not match',
    }),
};

export const tokenValidationQuerySchema = {
  query: z
    .object({
      token: z.string().trim().min(16, 'Invalid token').max(256),
    })
    .strict(),
};

export const activateAccountSchema = {
  body: z
    .object({
      token: z.string().trim().min(16, 'Invalid activation token').max(256),
      password: strongPasswordField('Password'),
      confirmPassword: z.string().min(1, 'Password confirmation is required').max(PASSWORD_MAX_BYTES),
    })
    .strict()
    .refine((data) => data.password === data.confirmPassword, {
      path: ['confirmPassword'],
      message: 'Password and confirmation do not match',
    }),
};

export const forgotPasswordSchema = {
  body: z
    .object({
      email: z.string().trim().toLowerCase().email('Please enter a valid email address').max(191),
    })
    .strict(),
};

export const resetPasswordSchema = {
  body: z
    .object({
      token: z.string().trim().min(16, 'Invalid reset token').max(256),
      newPassword: strongPasswordField('New password'),
      confirmPassword: z.string().min(1, 'Password confirmation is required').max(PASSWORD_MAX_BYTES),
    })
    .strict()
    .refine((data) => data.newPassword === data.confirmPassword, {
      path: ['confirmPassword'],
      message: 'New password and confirmation do not match',
    }),
};
