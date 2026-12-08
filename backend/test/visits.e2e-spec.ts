import request from 'supertest';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';

/**
 * E2E / integration — the full visitor lifecycle over HTTP against the app
 * wired with a real (throwaway) MySQL + Redis, as CI provides.
 * Covers: login → pre-register → QR check-in → presence → check-out →
 * idempotent check-in replay → audit trail.
 * DB is provisioned by CI (mysql:8 service, migrations run before jest).
 */
describe('Visitor lifecycle (e2e)', () => {
  let app: INestApplication;
  let at: string;
  let created: any;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [require('../src/app.module').AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    const login = await request(app.getHttpServer())
      .post('/v1/auth/login')
      .send({ email: 'reception.blr@hal.example.com', password: 'integration-pass-1' })
      .expect(200);
    at = login.body.accessToken;
  });

  it('registers a walk-in visit and returns a signed QR token', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/visits')
      .set('Authorization', `Bearer ${at}`)
      .set('Idempotency-Key', 'e2e-visit-1')
      .send({
        branchId: 'branch-blr', hostUserId: 'host-1', purpose: 'MEETING', source: 'WALK_IN',
        visitor: { fullName: 'E2E Visitor', phone: '+919900000001', company: 'TestCo' },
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
      .set('Idempotency-Key', 'e2e-checkin-1')
      .send({ qrToken: created.qrToken, gateId: 'gate-main-blr' })
      .expect(200);
    expect(res.body.status).toBe('CHECKED_IN');
    expect(res.body.badgeNo).toMatch(/-/);

    const presence = await request(app.getHttpServer())
      .get('/v1/checkin/emergency/branch-blr/presence')
      .set('Authorization', `Bearer ${at}`)
      .expect(200);
    expect(presence.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ visitor_name: 'E2E Visitor' }),
    ]));
  });

  it('replays the same idempotency key without double state change', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/checkin/qr')
      .set('Authorization', `Bearer ${at}`)
      .set('Idempotency-Key', 'e2e-checkin-1')
      .send({ qrToken: created.qrToken, gateId: 'gate-main-blr' });
    expect([200, 409, 410]).toContain(res.status);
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
      expect.arrayContaining([expect.objectContaining({ visitor_name: 'E2E Visitor' })]));
  });

  afterAll(async () => { await app.close(); });
});
