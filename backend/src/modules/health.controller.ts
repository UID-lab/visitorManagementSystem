import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { redisClient } from '../common/redis.module';
import { logger } from '../common/logger';
import { Public } from '../common/public.decorator';

type DependencyResult = { status: 'ok' } | { status: 'error'; errorType: string };

@Controller('health')
export class HealthController {
  constructor(private readonly db: DataSource) {}

  @Public()
  @Get('live')
  live() {
    // Liveness deliberately does not depend on external services.
    return { status: 'ok' };
  }

  @Public()
  @Get('ready')
  async ready() {
    const [database, redis] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
    ]);
    const checks = { database, redis };
    const ready = database.status === 'ok' && redis.status === 'ok';

    if (!ready) {
      logger.warn({
        event: 'health.readiness.failed',
        checks: {
          database: database.status,
          redis: redis.status,
        },
      }, 'Application readiness check failed');
      throw new ServiceUnavailableException({
        status: 'error',
        checks,
      });
    }

    return { status: 'ok', checks };
  }

  // Preserve the established /v1/health response contract for existing
  // callers and the Swagger schema while adding dependency diagnostics.
  @Public()
  @Get()
  async check() {
    const readiness = await this.ready();
    return {
      ...readiness,
      service: 'hal-vms-api',
      uptime: process.uptime(),
    };
  }

  @Public()
  @Get('ready/database')
  async databaseReady() {
    const result = await this.checkDatabase();
    if (result.status !== 'ok') {
      logger.warn({ event: 'health.database.failed', errorType: result.errorType });
      throw new ServiceUnavailableException({ status: 'error', dependency: 'database', errorType: result.errorType });
    }
    return { status: 'ok', dependency: 'database' };
  }

  @Public()
  @Get('ready/redis')
  async redisReady() {
    const result = await this.checkRedis();
    if (result.status !== 'ok') {
      logger.warn({ event: 'health.redis.failed', errorType: result.errorType });
      throw new ServiceUnavailableException({ status: 'error', dependency: 'redis', errorType: result.errorType });
    }
    return { status: 'ok', dependency: 'redis' };
  }

  private async checkDatabase(): Promise<DependencyResult> {
    try {
      await this.db.query('SELECT 1');
      return { status: 'ok' };
    } catch (error) {
      return { status: 'error', errorType: this.errorType(error) };
    }
  }

  private async checkRedis(): Promise<DependencyResult> {
    try {
      await redisClient.ping();
      return { status: 'ok' };
    } catch (error) {
      return { status: 'error', errorType: this.errorType(error) };
    }
  }

  private errorType(error: unknown): string {
    return error instanceof Error ? error.name : 'UnknownError';
  }
}
