import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Observable, tap } from 'rxjs';
import { logger } from '../logger';

// Structured JSON logs + request id for correlation with X-Ray and audit rows.
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<any> {
    const req = ctx.switchToHttp().getRequest();
    const requestId = (req.headers['x-request-id'] as string) || randomUUID();
    req.requestId = requestId;
    const start = Date.now();
    return next.handle().pipe(
      tap({
        next: () => logger.info({ requestId, route: req.route?.path, ms: Date.now() - start }, 'request.completed'),
        error: (e) => logger.error({ requestId, route: req.route?.path, err: e.message, ms: Date.now() - start }, 'request.failed'),
      }),
    );
  }
}
