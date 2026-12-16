import { z } from 'zod';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const optionalNullableTrimmed = (maxLen) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .nullish()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null || val === '') return null;
      return val;
    });

export const staffIdParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid staff profile ID format'),
    })
    .strict(),
};

export const listStaffSchema = {
  query: z
    .object({
      page: z.coerce.number().int().min(1).max(1000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      search: z.string().trim().max(120).optional().default(''),
      status: z
        .enum(['ALL', 'PENDING_ACTIVATION', 'ACTIVE', 'SUSPENDED', 'INACTIVE'])
        .optional()
        .default('ALL'),
      isAvailable: z.enum(['ALL', 'true', 'false']).optional().default('ALL'),
      assignableOnly: z
        .enum(['true', 'false'])
        .optional()
        .default('false')
        .transform((val) => val === 'true'),
    })
    .strict(),
};

export const updateStaffProfileSchema = {
  params: staffIdParamSchema.params,
  body: z
    .object({
      employeeCode: optionalNullableTrimmed(40),
      designation: z.string().trim().min(2, 'Designation must be at least 2 characters').max(100).optional(),
      department: optionalNullableTrimmed(100),
      maxActiveFilings: z.coerce.number().int().min(1).max(500).optional(),
      isAvailable: z.boolean().optional(),
      joinedAt: z
        .string()
        .trim()
        .max(32)
        .nullish()
        .transform((val) => {
          if (val === undefined) return undefined;
          if (val === null || val === '') return null;
          return val;
        })
        .refine(
          (val) => {
            if (val === undefined || val === null) return true;
            if (!ISO_DATE_REGEX.test(val)) return false;
            const d = new Date(`${val}T00:00:00.000Z`);
            return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
          },
          { message: 'Joined date must be a valid YYYY-MM-DD date' }
        ),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'Provide at least one editable staff profile field',
    }),
};
