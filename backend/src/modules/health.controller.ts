import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { redisClient } from '../common/redis.module';
import { Public } from '../common/public.decorator';

@Controller('health')
export class HealthController {
  constructor(private db: DataSource) {}

  @Public()
  @Get('live')
  live() { return { status: 'ok' }; }

  @Public()
  @Get()
  async check() {
    try {
      await Promise.all([this.db.query('SELECT 1'), redisClient.ping()]);
    } catch {
      throw new ServiceUnavailableException('Required data service unavailable');
    }
    return { status: 'ok', service: 'hal-vms-api', uptime: process.uptime() };
  }
}
