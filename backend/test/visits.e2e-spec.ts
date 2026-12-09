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
  let host: string;
  let guard: string;
  let admin: string;
  let approver: string;
  const meeting = { category: 'MEETING', subject: 'Verification meeting', agenda: 'Inspect the visitor flow', location: 'Lab' };
  const checkinKey = randomUUID();
  const visitorName = `E2E Visitor ${checkinKey}`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [require('../src/app.module').AppModule] })
      .overrideProvider(QueueProducer).useValue({
        enqueueInvite: async () => undefined,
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
    async function token(name: string) {
      return (await request(app.getHttpServer()).post('/v1/auth/login')
        .send({email: name + '@hal.example.com', password: 'Dev@12345'}).expect(200)).body.accessToken;
    }
    host = await token('host.ravi');
    guard = await token('security.blr');
    admin = await token('admin.blr');
    approver = await token('approver.blr');
  });

  it('registers a walk-in visit and returns a signed QR token', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/visits')
      .set('Authorization', `Bearer ${at}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: 'branch-blr', hostUserId: 'user-host-ravi', hostEmployeeId: 'EMP-0005', meeting, source: 'WALK_IN',
        visitor: { fullName: visitorName, phone: `+91${Date.now().toString().slice(-10)}`, company: 'TestCo', division: 'Flight Test' },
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
      .set('Authorization', `Bearer ${guard}`)
      .set('Idempotency-Key', checkinKey)
      .send({ qrToken: created.qrToken, gateId: 'gate-blr-main' })
      .expect(200);
    expect(res.body.status).toBe('CHECKED_IN');
    expect(res.body.badgeNo).toMatch(/-/);

    const presence = await request(app.getHttpServer())
      .get('/v1/checkin/emergency/branch-blr/presence')
      .set('Authorization', `Bearer ${guard}`)
      .expect(200);
    expect(presence.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ visitor_name: visitorName, division: 'Flight Test' }),
    ]));
  });

  it('replays the same idempotency key without double state change', async () => {
    const res = await request(app.getHttpServer())
      .post('/v1/checkin/qr')
      .set('Authorization', `Bearer ${guard}`)
      .set('Idempotency-Key', checkinKey)
      .send({ qrToken: created.qrToken, gateId: 'gate-blr-main' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ visitId: created.visit.id, status: 'CHECKED_IN' });
  });

  it('checks out and clears presence', async () => {
    await request(app.getHttpServer())
      .post(`/v1/checkin/${created.visit.id}/checkout`)
      .set('Authorization', `Bearer ${guard}`)
      .expect(200);

    const presence = await request(app.getHttpServer())
      .get('/v1/checkin/emergency/branch-blr/presence')
      .set('Authorization', `Bearer ${guard}`)
      .expect(200);
    expect(presence.body).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ visitor_name: visitorName })]));
  });

  it('returns only the authorized workspace and rejects other role workflows', async () => {
    const home = await request(app.getHttpServer()).get('/v1/auth/me').set('Authorization', 'Bearer '+host).expect(200);
    expect(home.body.permissions).toContain('visit.pre_register');
    expect(home.body.permissions).not.toContain('checkin.execute');
    await request(app.getHttpServer()).post('/v1/checkin/qr/review').set('Authorization', 'Bearer '+host)
      .send({qrToken: created.qrToken}).expect(403);
    await request(app.getHttpServer()).get('/v1/reports/branches/branch-nsk/activity')
      .set('Authorization', 'Bearer '+admin).expect(403);
  });

  it('pre-registers, reviews a pasted pass, compares against stored details and scopes division reports', async () => {
    const phone = '+919' + String(Date.now()).slice(-9);
    const originalDivision = 'Original ' + checkinKey;
    const currentDivision = 'Current ' + checkinKey;
    const schedule = { scheduledStart: new Date().toISOString(), scheduledEnd: new Date(Date.now()+3600000).toISOString() };
    const create = (division: string) => request(app.getHttpServer()).post('/v1/visits').set('Authorization','Bearer '+host)
      .send({branchId:'branch-blr',hostUserId:'user-host-ravi',hostEmployeeId:'EMP-0005',meeting,source:'PRE_REG',...schedule,
        visitor:{fullName: 'Repeat visitor',phone,division}}).expect(201);
    const prior = (await create(originalDivision)).body;
    const current = (await create(currentDivision)).body;
    const review = await request(app.getHttpServer()).post('/v1/checkin/qr/review').set('Authorization','Bearer '+guard)
      .send({ qrToken: '  ' + current.qrToken + '\n' }).expect(200);
    expect(review.body.fields).toContainEqual({key:'division',submitted:currentDivision,stored:originalDivision,match:false});
    expect(review.body.history).toEqual(expect.arrayContaining([expect.objectContaining({id:prior.visit.id})]));
    await request(app.getHttpServer()).post('/v1/checkin/qr').set('Authorization','Bearer '+guard)
      .send({qrToken:current.qrToken, gateId:'gate-blr-main'}).expect(200);
    const today = new Date(Date.now()+330*60000).toISOString().slice(0,10);
    const activity = await request(app.getHttpServer()).get('/v1/reports/branches/branch-blr/activity')
      .query({from:today,to:today,division:currentDivision}).set('Authorization','Bearer '+admin).expect(200);
    expect(activity.body.byDivision).toEqual([{division:currentDivision,total:1,checkIns:1,checkOuts:0,inside:1,pending:0,overstays:0}]);
    await request(app.getHttpServer()).post('/v1/checkin/'+current.visit.id+'/checkout').set('Authorization','Bearer '+guard).expect(200);
  });

  it('blocks entry until the correct reviewers approve every declared gadget', async () => {
    const visitor = { fullName:'Approval fixture', phone:'+919'+String(Date.now()).slice(-9) };
    const body = {
      branchId:'branch-blr', hostUserId:'user-host-ravi', hostEmployeeId:'EMP-0005',
      source:'PRE_REG', approvalPolicy:'HOST_THEN_APPROVER', meeting, visitor,
      scheduledStart: new Date().toISOString(), scheduledEnd: new Date(Date.now()+3600000).toISOString(),
      gadgets:[{name:'Laptop',serialNumber:'SER-01'}],
    };
    const routes = request(app.getHttpServer());
    const auth = (token: string) => 'Bearer '+token;
    await routes.post('/v1/visits').set('Authorization',auth(host)).send({...body,hostEmployeeId:'WRONG'}).expect(403);
    const pass = (await routes.post('/v1/visits').set('Authorization',auth(host)).send(body).expect(201)).body;
    expect(pass.visit.status).toBe('PENDING_APPROVAL');
    const scan = () => routes.post('/v1/checkin/qr').set('Authorization',auth(guard)).send({qrToken:pass.qrToken,gateId:'gate-blr-main'});
    await scan().expect(403);
    const pending = (token: string) => routes.get('/v1/approvals/pending?branchId=branch-blr').set('Authorization',auth(token)).expect(200);
    expect((await pending(approver)).body.some((item: any) => item.visitId === pass.visit.id)).toBe(false);
    const step = (await pending(host)).body.find((item: any) => item.visitId === pass.visit.id);
    const decide = (id: string, token: string, gadgetsReviewed = false) => routes.post('/v1/approvals/'+id+'/decide')
      .set('Authorization',auth(token)).send({decision:'APPROVED',gadgetsReviewed});
    await decide(step.id,approver).expect(403);
    await decide(step.id,host).expect(200);
    const next = (await pending(approver)).body.find((item: any) => item.visitId === pass.visit.id);
    expect(next.requiresGadgetReview).toBe(true);
    expect(next.meeting.location).toBe('Lab');
    await decide(next.id,approver).expect(409);
    await decide(next.id,approver,true).expect(200);
    const preview = await routes.post('/v1/checkin/qr/review').set('Authorization',auth(guard)).send({qrToken:pass.qrToken}).expect(200);
    expect(preview.body.gadgets[0].serialNumber).toBe('SER-01');
    await scan().expect(200);
    await routes.post('/v1/checkin/'+pass.visit.id+'/checkout').set('Authorization',auth(guard)).expect(200);
  });

  afterAll(async () => {
    await app?.close();
    redisClient.disconnect();
  });
});
