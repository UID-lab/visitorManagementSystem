import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Observable, tap } from 'rxjs';
import { logger } from '../logger';

// Structured JSON logs + request id for correlation with X-Ray and audit rows.
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<any> {
    const req = ctx.switchToHttp().getRequest();
    const incoming = req.headers['x-request-id'];
    const requestId = typeof incoming === 'string' && /^[a-f0-9-]{36}$/i.test(incoming) ? incoming : randomUUID();
    req.requestId = requestId;
    const start = Date.now();
    return next.handle().pipe(
      tap({
        next: () => logger.info({ requestId, route: req.route?.path, ms: Date.now() - start }, 'request.completed'),
        error: (e) => logger.error({ requestId, route: req.route?.path, errorType: e?.constructor?.name, status: typeof e?.getStatus === 'function' ? e.getStatus() : 500, ms: Date.now() - start }, 'request.failed'),
      }),
    );
  }
}
