import { CallHandler, ExecutionContext, Injectable, NestInterceptor, UnprocessableEntityException } from '@nestjs/common';
import { Request } from 'express';
import { createHash } from 'node:crypto';
import { mergeMap, of } from 'rxjs';
import { AuthedUser } from '../auth.types';
import { redisClient } from '../redis.module';

const TTL = 24 * 3600;

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  async intercept(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthedUser }>();
    const key = req.headers['idempotency-key'];
    if (!req.user || typeof key !== 'string' || !['POST', 'PATCH', 'PUT'].includes(req.method)) {
      return next.handle();
    }

    const bodyHash = createHash('sha256').update(JSON.stringify(req.body ?? {})).digest('hex');
    const scope = [req.user.tenantId, req.user.userId, req.method, req.originalUrl, key];
    const cacheKey = 'idem:' + createHash('sha256').update(JSON.stringify(scope)).digest('hex');

    const cached = await redisClient.get(cacheKey);
    if (cached) {
      const { bodyHash: previousHash, data } = JSON.parse(cached);
      if (previousHash !== bodyHash) {
        throw new UnprocessableEntityException({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'Key reused with different payload' });
      }
      return of(data);
    }

    return next.handle().pipe(
      mergeMap(async (data) => {
        if (data !== undefined) {
          await redisClient.setex(cacheKey, TTL, JSON.stringify({ bodyHash, data }));
        }
        return data;
      }),
    );
  }
}
