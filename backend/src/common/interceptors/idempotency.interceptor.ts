import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Request, Response } from 'express';
import { createHash } from 'crypto';
import { of, tap } from 'rxjs';
import { redisClient } from '../redis.module';

const TTL = 24 * 3600; // 24h

/**
 * Idempotency for mutating endpoints (D7).
 * If `Idempotency-Key` is present: hash(key + body) → store response for 24h.
 * Retries (kiosk flaky network) replay the stored response instead of double-writing.
 * A mismatched body under the same key returns 422 — protects against client bugs.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  async intercept(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest<Request & { method: string }>();
    const res = ctx.switchToHttp().getResponse<Response>();
    if (!['POST', 'PATCH', 'PUT'].includes(req.method)) return next.handle();

    const key = req.headers['idempotency-key'] as string | undefined;
    if (!key) return next.handle();

    const bodyHash = createHash('sha256').update(JSON.stringify(req.body ?? {})).digest('hex');
    const cacheKey = `idem:${key}`;

    const stored = await redisClient.get(`${cacheKey}:body`);
    if (stored) {
      if (stored !== bodyHash) {
        res.status(422).json({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'Key reused with different payload' });
        return of();
      }
      const cached = await redisClient.get(`${cacheKey}:res`);
      if (cached) { res.status(200).json(JSON.parse(cached)); return of(); }
    }
    await redisClient.setex(`${cacheKey}:body`, TTL, bodyHash);

    return next.handle().pipe(
      tap({
        next: (data) => { if (data !== undefined) redisClient.setex(`${cacheKey}:res`, TTL, JSON.stringify({ statusCode: res.statusCode, data })); },
      }),
    );
  }
}
