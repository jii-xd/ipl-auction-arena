export class AppError extends Error {
  constructor(message, status = 400, code = 'BAD_REQUEST', details = null) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function fail(message, status = 400, code = 'BAD_REQUEST', details = null) {
  return new AppError(message, status, code, details);
}

export function asHttpError(error) {
  if (error?.name === 'ZodError') {
    return {
      status: 400,
      code: 'VALIDATION_ERROR',
      message: error.issues?.[0]?.message || 'Invalid request input',
      issues: error.issues
    };
  }
  if (error?.code === 11000) {
    const field = Object.keys(error.keyPattern || {})[0] || 'record';
    return {
      status: 409,
      code: 'DUPLICATE_KEY',
      message: `Duplicate ${field} already exists`
    };
  }
  if (error?.name === 'CastError') {
    return {
      status: 400,
      code: 'INVALID_ID',
      message: `Invalid identifier for ${error.path}`
    };
  }
  return {
    status: error?.status || 500,
    code: error?.code || 'INTERNAL_ERROR',
    message: error?.message || 'Unexpected server error',
    issues: error?.issues
  };
}
