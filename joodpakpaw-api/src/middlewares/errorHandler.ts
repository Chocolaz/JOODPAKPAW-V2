import { Request, Response, NextFunction } from 'express';

export interface FieldValidationError {
  field: string;
  tag: string;
  value: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly errors?: FieldValidationError[];

  constructor(
    message: string,
    statusCode = 500,
    code = 'INTERNAL_SERVER_ERROR',
    details?: unknown,
    errors?: FieldValidationError[]
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.errors = errors;
    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace(this, this.constructor);
  }
}

export function notFoundHandler(req: Request, res: Response, _next?: NextFunction): void {
  const message = `Cannot ${req.method} ${req.originalUrl}`;
  res.status(404).json({
    code: 'ROUTE_NOT_FOUND',
    message,
  });
}

export function errorHandler(
  err: Error | AppError | (Error & { status?: number; type?: string; code?: string; name?: string }),
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  let statusCode = err instanceof AppError ? err.statusCode : 500;
  let errorCode = err instanceof AppError ? err.code : 'INTERNAL_SERVER_ERROR';
  let errorMessage = err.message || 'Internal Server Error';
  const errors = err instanceof AppError ? err.errors : undefined;

  if (!(err instanceof AppError)) {
    const anyErr = err as { status?: number; type?: string; code?: string; name?: string };
    // Malformed JSON body
    if (err instanceof SyntaxError && (anyErr.status === 400 || anyErr.type === 'entity.parse.failed')) {
      statusCode = 400;
      errorCode = 'T-2007';
      errorMessage = 'Invalid JSON payload.';
    } else if (anyErr.name === 'MulterError') {
      statusCode = anyErr.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      errorCode = 'T-2007';
      errorMessage =
        anyErr.code === 'LIMIT_FILE_SIZE'
          ? 'Uploaded file exceeds the 10MB size limit.'
          : anyErr.code === 'LIMIT_FILE_COUNT'
            ? 'Too many uploaded files (maximum 10).'
            : err.message || 'Invalid file upload.';
    } else if (anyErr.code === 'P2002') {
      statusCode = 409;
      errorCode = 'B-4001';
      errorMessage = 'A record with the same unique value already exists.';
    } else if (anyErr.code === 'P2003') {
      statusCode = 400;
      errorCode = 'T-2007';
      errorMessage = 'Invalid reference ID provided.';
    } else if (anyErr.code === 'P2025') {
      statusCode = 404;
      errorCode = 'DB-1002';
      errorMessage = 'Requested record was not found.';
    }
  }

  // In production, mask unhandled 500 internal errors
  const message =
    process.env.NODE_ENV === 'production' && statusCode === 500
      ? 'An unexpected internal server error occurred.'
      : errorMessage;

  // Redact any password field values in validation errors
  const sanitizedErrors = errors?.map((e) => ({
    field: e.field,
    tag: e.tag,
    value: e.field.toLowerCase().includes('password') ? '[REDACTED]' : e.value,
  }));

  const responseBody: Record<string, unknown> = {
    code: errorCode,
    message,
  };

  if (sanitizedErrors && sanitizedErrors.length > 0) {
    responseBody.errors = sanitizedErrors;
  }

  // Attach data if details is a structured object (e.g. A-3006 { email })
  if (
    err instanceof AppError &&
    err.details &&
    typeof err.details === 'object' &&
    !Array.isArray(err.details)
  ) {
    responseBody.data = err.details;
  }

  res.status(statusCode).json(responseBody);
}
