import { z } from 'zod';
import { parseUtcDateString } from '../filings/filings.validation.js';

export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED'];
export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
export const TASK_SCOPES = ['ALL', 'MY_TASKS', 'UNASSIGNED'];
export const TASK_TYPES = ['ALL', 'FILING_LINKED', 'STANDALONE'];
export const TASK_DUE_BUCKETS = ['ALL', 'OVERDUE', 'DUE_7_DAYS', 'NO_DUE_DATE'];

export { parseUtcDateString };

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

const optionalNullableUuid = (label) =>
  z
    .string()
    .trim()
    .nullish()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null || val === '') return null;
      return val;
    })
    .refine((val) => val === undefined || val === null || z.string().uuid().safeParse(val).success, {
      message: `Invalid ${label} ID format`,
    });

const optionalNullableUtcDate = z
  .string()
  .trim()
  .nullish()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    return val;
  })
  .refine((val) => val === undefined || val === null || parseUtcDateString(val) !== null, {
    message: 'Enter a valid due date in YYYY-MM-DD format',
  })
  .transform((val) => {
    if (val === undefined || val === null) return val;
    return parseUtcDateString(val);
  });

const expectedUpdatedAtField = z
  .string()
  .trim()
  .min(1, 'expectedUpdatedAt concurrency token is required')
  .refine((val) => !Number.isNaN(new Date(val).getTime()), {
    message: 'expectedUpdatedAt must be a valid ISO timestamp',
  })
  .transform((val) => new Date(val));

export const taskIdParamSchema = {
  params: z
    .object({
      id: z.string().uuid('Invalid task ID format'),
    })
    .strict(),
};

const sharedListQueryObject = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(15),
    search: z.string().trim().max(120).optional().default(''),
    status: z.enum(['ALL', ...TASK_STATUSES]).optional().default('ALL'),
    priority: z.enum(['ALL', ...TASK_PRIORITIES]).optional(),
    clientId: z.string().uuid('Invalid client ID filter').optional(),
    filingId: z.string().uuid('Invalid filing ID filter').optional(),
    assignedToId: z.string().uuid('Invalid assigned staff profile ID filter').optional(),
    scope: z.enum(TASK_SCOPES).optional().default('ALL'),
    taskType: z.enum(TASK_TYPES).optional().default('ALL'),
    dueBucket: z.enum(TASK_DUE_BUCKETS).optional().default('ALL'),
    sortBy: z
      .enum(['dueDate', 'priority', 'status', 'createdAt', 'updatedAt'])
      .optional()
      .default('dueDate'),
    sortOrder: z.enum(['asc', 'desc']).optional().default('asc'),
  })
  .strict();

export const listTasksSchema = {
  query: sharedListQueryObject,
};

export const listFilingTasksSchema = {
  params: z
    .object({
      filingId: z.string().uuid('Invalid filing ID format'),
    })
    .strict(),
  query: sharedListQueryObject,
};

export const listClientTasksSchema = {
  params: z
    .object({
      clientId: z.string().uuid('Invalid client ID format'),
    })
    .strict(),
  query: sharedListQueryObject,
};

export const createTaskSchema = {
  body: z
    .object({
      clientId: optionalNullableUuid('client'),
      filingId: optionalNullableUuid('filing'),
      title: z.string().trim().min(2, 'Task title must be at least 2 characters').max(200),
      description: optionalNullableTrimmed(4000),
      priority: z.enum(TASK_PRIORITIES).optional().default('MEDIUM'),
      assignedToId: optionalNullableUuid('assigned staff profile'),
      dueDate: optionalNullableUtcDate,
    })
    .strict()
    .refine((data) => Boolean(data.filingId) || Boolean(data.clientId), {
      message: 'Select either a parent filing or a client for standalone task creation',
      path: ['clientId'],
    }),
};

export const updateTaskSchema = {
  params: taskIdParamSchema.params,
  body: z
    .object({
      expectedUpdatedAt: expectedUpdatedAtField,
      title: z.string().trim().min(2, 'Task title must be at least 2 characters').max(200).optional(),
      description: optionalNullableTrimmed(4000),
      priority: z.enum(TASK_PRIORITIES).optional(),
      assignedToId: optionalNullableUuid('assigned staff profile'),
      dueDate: optionalNullableUtcDate,
    })
    .strict()
    .refine(
      (data) =>
        data.title !== undefined ||
        data.description !== undefined ||
        data.priority !== undefined ||
        data.assignedToId !== undefined ||
        data.dueDate !== undefined,
      {
        message: 'Provide at least one editable task field alongside expectedUpdatedAt',
      }
    ),
};

export const transitionTaskSchema = {
  params: taskIdParamSchema.params,
  body: z
    .object({
      expectedCurrentStatus: z.enum(TASK_STATUSES),
      expectedUpdatedAt: expectedUpdatedAtField,
      toStatus: z.enum(TASK_STATUSES),
      reason: optionalNullableTrimmed(1000),
    })
    .strict(),
};
