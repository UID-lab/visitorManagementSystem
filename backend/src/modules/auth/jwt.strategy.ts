import { Injectable, NestMiddleware } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request, Response, NextFunction } from 'express';
import { AppConfig } from '../../config/config.service';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuthedUser } from '../../common/auth.types';
import { redisClient } from '../../common/redis.module';

/**
 * Auth middleware rather than a passport strategy: validates the JWT,
 * rejects tokens in the logout/deny list, and attaches req.user.
 * A denied-tokens list is required because stateless JWTs can't otherwise
 * be revoked before expiry; entries live in Redis with TTL = remaining token life.
 */
@Injectable()
export class JwtAuthMiddleware implements NestMiddleware {
  constructor(private jwt: JwtService, @InjectDataSource() private ds: DataSource) {}
  async use(req: Request, res: Response, next: NextFunction) {
    const [scheme, token] = (req.headers.authorization || '').split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) { /* anonymous: @Public routes proceed, guards reject the rest */ return next(); }

    if (await redisClient.get(`deny:${token}`)) {
      return res.status(401).json({ code: 'TOKEN_REVOKED', message: 'Token revoked' });
    }
    try {
      const payload = await this.jwt.verifyAsync(token, { secret: AppConfig.jwt.accessSecret, issuer: AppConfig.jwt.issuer });
      if (payload.familyId && await redisClient.get(`rt-revoked:${payload.familyId}`)) {
        return res.status(401).json({ code: 'TOKEN_REVOKED', message: 'Token revoked' });
      }
      const [active] = await this.ds.query(
        'SELECT id FROM users WHERE id=? AND tenant_id=? AND is_active=TRUE AND must_change_password=FALSE AND auth_version=?',
        [payload.sub, payload.tenantId, payload.authVersion ?? 0],
      );
      if (!active) return next();
      (req as Request & { user?: AuthedUser }).user = { userId: payload.sub, tenantId: payload.tenantId, roles: payload.roles } as AuthedUser;
      next();
    } catch (e) {
      next();
    }
  }
}
