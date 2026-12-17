jest.mock('../common/redis.module', () => ({
  redisClient: { ping: jest.fn() },
}));
jest.mock('../common/logger', () => ({
  logger: { warn: jest.fn() },
}));

import { ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { redisClient } from '../common/redis.module';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  const ping = redisClient.ping as jest.Mock;
  const query = jest.fn();
  let controller: HealthController;

  beforeEach(() => {
    jest.clearAllMocks();
    query.mockResolvedValue([{ 1: 1 }]);
    ping.mockResolvedValue('PONG');
    controller = new HealthController({ query } as unknown as DataSource);
  });

  it('reports liveness without querying dependencies', () => {
    expect(controller.live()).toEqual({ status: 'ok' });
    expect(query).not.toHaveBeenCalled();
    expect(ping).not.toHaveBeenCalled();
  });

  it('preserves the legacy health response shape and reports readiness checks', async () => {
    await expect(controller.check()).resolves.toMatchObject({
      status: 'ok',
      service: 'hal-vms-api',
      checks: {
        database: { status: 'ok' },
        redis: { status: 'ok' },
      },
    });
    expect(typeof (await controller.check()).uptime).toBe('number');
  });

  it('reports readiness when MySQL and Redis respond', async () => {
    await expect(controller.ready()).resolves.toEqual({
      status: 'ok',
      checks: { database: { status: 'ok' }, redis: { status: 'ok' } },
    });
  });

  it('identifies a database failure without leaking its message', async () => {
    query.mockRejectedValue(new Error('password=do-not-log'));
    await expect(controller.ready()).rejects.toMatchObject({
      status: 503,
      response: {
        status: 'error',
        checks: { database: { status: 'error', errorType: 'Error' }, redis: { status: 'ok' } },
      },
    });
    await expect(controller.databaseReady()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('identifies a Redis failure without leaking its message', async () => {
    ping.mockRejectedValue(new Error('redis://user:secret@example'));
    await expect(controller.ready()).rejects.toMatchObject({
      status: 503,
      response: {
        status: 'error',
        checks: { database: { status: 'ok' }, redis: { status: 'error', errorType: 'Error' } },
      },
    });
    await expect(controller.redisReady()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
