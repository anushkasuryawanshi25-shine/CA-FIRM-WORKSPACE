/**
 * Wraps async Express handlers to forward errors to centralized error middleware.
 * @param {Function} fn
 * @returns {Function}
 */
export function asyncHandler(fn) {
  return function wrappedHandler(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
