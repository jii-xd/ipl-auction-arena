import { asHttpError } from '../utils/errors.js';

export const asyncRoute = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

export function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(error, _req, res, _next) {
  const mapped = asHttpError(error);
  if (mapped.status === 500) {
    console.error('[API Error]', error);
  }
  res.status(mapped.status).json({
    error: mapped.status === 500 ? 'Internal server error. Please check server logs.' : mapped.message,
    code: mapped.code,
    ...(mapped.issues ? { issues: mapped.issues } : {})
  });
}
