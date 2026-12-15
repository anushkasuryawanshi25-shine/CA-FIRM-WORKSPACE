import { AppError } from '../utils/AppError.js';

/**
 * Validates req.body, req.query, and req.params against Zod schemas.
 * @param {{ body?: import('zod').ZodTypeAny, query?: import('zod').ZodTypeAny, params?: import('zod').ZodTypeAny }} schemas
 */
export function validate(schemas) {
  return (req, _res, next) => {
    const details = [];

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        details.push(...formatIssues('params', result.error.issues));
      } else {
        req.params = result.data;
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        details.push(...formatIssues('query', result.error.issues));
      } else {
        req.query = result.data;
      }
    }

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        details.push(...formatIssues('body', result.error.issues));
      } else {
        req.body = result.data;
      }
    }

    if (details.length > 0) {
      return next(new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', details));
    }

    return next();
  };
}

function formatIssues(location, issues) {
  return issues.map((issue) => ({
    location,
    path: issue.path.join('.'),
    message: issue.message,
  }));
}
