import { z } from 'zod';

const optionalTrimmed = (maxLen) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .transform((val) => (val === '' ? null : val ?? undefined));

export const userIdParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid user ID format'),
    })
    .strict(),
};

export const listUsersSchema = {
  query: z
    .object({
      page: z.coerce.number().int().min(1).max(1000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      search: z.string().trim().max(120).optional().default(''),
      role: z.enum(['ALL', 'ADMIN', 'STAFF', 'CLIENT']).optional().default('ALL'),
      status: z
        .enum(['ALL', 'PENDING_ACTIVATION', 'ACTIVE', 'SUSPENDED', 'INACTIVE'])
        .optional()
        .default('ALL'),
    })
    .strict(),
};

export const createUserSchema = {
  body: z
    .object({
      role: z.enum(['STAFF', 'CLIENT'], {
        errorMap: () => ({ message: 'Admin can only provision STAFF or CLIENT accounts' }),
      }),
      fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(150),
      email: z.string().trim().toLowerCase().email('Please enter a valid email address').max(191),
      phone: optionalTrimmed(30),
      designation: optionalTrimmed(100),
      department: optionalTrimmed(100),
      employeeCode: optionalTrimmed(40),
    })
    .strict()
    .superRefine((data, ctx) => {
      if (data.role === 'STAFF' && (!data.designation || data.designation.trim().length < 2)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['designation'],
          message: 'Designation is required when creating a STAFF account',
        });
      }
    }),
};

export const updateUserSchema = {
  params: userIdParamSchema.params,
  body: z
    .object({
      fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(150).optional(),
      phone: optionalTrimmed(30),
      designation: z.string().trim().min(2, 'Designation must be at least 2 characters').max(100).optional(),
      department: optionalTrimmed(100),
      employeeCode: optionalTrimmed(40),
      isAvailable: z.boolean().optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Provide at least one editable field',
    }),
};

export const updateUserStatusSchema = {
  params: userIdParamSchema.params,
  body: z
    .object({
      status: z.enum(['ACTIVE', 'SUSPENDED', 'INACTIVE', 'PENDING_ACTIVATION']),
      reason: optionalTrimmed(250),
    })
    .strict(),
};
