import { CallHandler, ConflictException, ExecutionContext, Injectable, NestInterceptor, UnprocessableEntityException } from '@nestjs/common';
import { Request } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { catchError, mergeMap, of, throwError } from 'rxjs';
import { AuthedUser } from '../auth.types';
import { logger } from '../logger';
import { redisClient } from '../redis.module';

const TTL = 24 * 3600;
const updateOwned = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
  if ARGV[2] == '' then return redis.call('DEL', KEYS[1]) end
  return redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
`;

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  async intercept(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthedUser }>();
    const key = req.headers['idempotency-key'];
    if (!req.user || typeof key !== 'string' || !['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) {
      return next.handle();
    }

    const bodyHash = createHash('sha256').update(JSON.stringify(req.body ?? {})).digest('hex');
    const scope = [req.user.tenantId, req.user.userId, req.method, req.originalUrl, key];
    const cacheKey = 'idem:' + createHash('sha256').update(JSON.stringify(scope)).digest('hex');
    const claim = JSON.stringify({ bodyHash, owner: randomUUID() });
    if (!await redisClient.set(cacheKey, claim, 'EX', 300, 'NX')) {
      const raw = await redisClient.get(cacheKey);
      if (!raw) throw new ConflictException('Request changed while checking its status. Retry with the same key.');
      const cached = JSON.parse(raw);
      if (cached.bodyHash !== bodyHash) {
        throw new UnprocessableEntityException({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'Key reused with different payload' });
      }
      if (cached.owner) throw new ConflictException('Request already in progress. Retry with the same key.');
      return of(cached.data ?? undefined);
    }

    const save = async (value: string) => {
      try { await redisClient.eval(updateOwned, 1, cacheKey, claim, value, TTL); }
      catch { logger.warn({ route: req.route?.path }, 'idempotency.receipt_unavailable'); }
    };
    return next.handle().pipe(
      mergeMap(async data => { await save(JSON.stringify({ bodyHash, data: data ?? null })); return data; }),
      catchError(error => of(null).pipe(
        mergeMap(async () => save('')),
        mergeMap(() => throwError(() => error)),
      )),
    );
  }
}
