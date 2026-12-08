import request from 'supertest';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { redisClient } from '../src/common/redis.module';
import { QueueProducer } from '../src/modules/queue/queue.producer';
import { randomUUID } from 'node:crypto';
import { IdempotencyInterceptor } from '../src/common/interceptors/idempotency.interceptor';

/**
 * E2E / integration — the full visitor lifecycle over HTTP against the app
 * wired with a real (throwaway) MySQL + Redis, as CI provides.
 * Covers: login → pre-register → QR check-in → presence → check-out →
 * idempotent check-in replay. SQS dispatch is stubbed in this suite.
 * Run against the seeded Compose database and Redis.
 */
describe('Visitor lifecycle (e2e)', () => {
  let app: INestApplication;
  let at: string;
  let created: any;
  const checkinKey = randomUUID();
  const visitorName = `E2E Visitor ${checkinKey}`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [require('../src/app.module').AppModule] })
      .overrideProvider(QueueProducer).useValue({
        enqueueScreening: async () => undefined,
        enqueueCheckInNotification: async () => undefined,
        enqueueCheckOutNotification: async () => undefined,
      }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.setGlobalPrefix('v1');
    app.useGlobalInterceptors(new IdempotencyInterceptor());
    await app.init();

    const login = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: 'reception.blr@hal.example.com', password: 'Dev@12345' })
      .expect(200);
    at = login.body.accessToken;
  });

  it('registers a walk-in visit and returns a signed QR token', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/visits')
      .set('Authorization', `Bearer ${at}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: 'branch-blr', hostUserId: 'user-host-ravi', purpose: 'MEETING', source: 'WALK_IN',
        visitor: { fullName: visitorName, phone: `+91${Date.now().toString().slice(-10)}`, company: 'TestCo' },
        scheduledStart: new Date().toISOString(),
        scheduledEnd: new Date(Date.now() + 2 * 3600e3).toISOString(),
      })
      .expect(201);
    expect(res.body.qrToken).toMatch(/^v1\|/);
    created = res.body;
  });

  it('checks in via QR and writes presence', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/checkin/qr')
      .set('Authorization', `Bearer ${at}`)
      .set('Idempotency-Key', checkinKey)
      .send({ qrToken: created.qrToken, gateId: 'gate-blr-main' })
      .expect(200);
    expect(res.body.status).toBe('CHECKED_IN');
    expect(res.body.badgeNo).toMatch(/-/);

    const presence = await request(app.getHttpServer())
      .get('/v1/checkin/emergency/branch-blr/presence')
      .set('Authorization', `Bearer ${at}`)
      .expect(200);
    expect(presence.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ visitor_name: visitorName }),
    ]));
  });

  it('replays the same idempotency key without double state change', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/checkin/qr')
      .set('Authorization', `Bearer ${at}`)
      .set('Idempotency-Key', checkinKey)
      .send({ qrToken: created.qrToken, gateId: 'gate-blr-main' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ visitId: created.visit.id, status: 'CHECKED_IN' });
  });

  it('checks out and clears presence', async () => {
    await request(app.getHttpServer())
      .post(`/v1/checkin/${created.visit.id}/checkout`)
      .set('Authorization', `Bearer ${at}`)
      .expect(200);

    const presence = await request(app.getHttpServer())
      .get('/v1/checkin/emergency/branch-blr/presence')
      .set('Authorization', `Bearer ${at}`)
      .expect(200);
    expect(presence.body).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ visitor_name: visitorName })]));
  });

  afterAll(async () => {
    await app?.close();
    redisClient.disconnect();
  });
});
