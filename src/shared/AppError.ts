export class AppError extends Error {
  readonly statusCode: number;
  readonly errors?: unknown;

  constructor(statusCode: number, message: string, errors?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    if (errors !== undefined) this.errors = errors;
  }

  static badRequest(message = 'Bad request', errors?: unknown): AppError {
    return new AppError(400, message, errors);
  }
  static unauthorized(message = 'Unauthorized'): AppError {
    return new AppError(401, message);
  }
  static forbidden(message = 'Forbidden'): AppError {
    return new AppError(403, message);
  }
  static notFound(message = 'Resource not found'): AppError {
    return new AppError(404, message);
  }
  static conflict(message = 'Conflict'): AppError {
    return new AppError(409, message);
  }
}
