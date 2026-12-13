import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Response } from 'express';
import { randomUUID } from 'crypto';

// Stable error envelope matching the OpenAPI Error schema. Codes are the
// contract; messages are free text. requestId correlates with logs.
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const requestId = randomUUID();
    if (exception instanceof HttpException) {
      const body = exception.getResponse() as any;
      res.status(exception.getStatus()).json({
        code: body?.code || mapStatusToCode(exception.getStatus()),
        message: body?.message || exception.message,
        requestId,
        details: Array.isArray(body?.message) ? body.message : undefined,
      });
    } else {
      // Never leak stack traces to clients
      res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        requestId,
      });
    }
  }
}

const mapStatusToCode = (s: number) =>
  ({ 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 410: 'GONE', 422: 'UNPROCESSABLE_ENTITY', 429: 'RATE_LIMITED', 501: 'NOT_IMPLEMENTED', 503: 'SERVICE_UNAVAILABLE' } as Record<number, string>)[s] || 'BAD_REQUEST';
