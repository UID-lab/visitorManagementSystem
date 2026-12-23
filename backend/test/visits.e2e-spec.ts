import request from 'supertest';
import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { redisClient } from '../src/common/redis.module';
import { QueueProducer } from '../src/modules/queue/queue.producer';
import { DataSource, type EntityManager } from 'typeorm';
import { createHash, randomUUID } from 'node:crypto';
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
  const sampleImage = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAMAAwDAREAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAUH/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AgigyIAAB/9k=';
  const evidence = { face: sampleImage, governmentId: sampleImage };
  const meeting = { category: 'MEETING', subject: 'Verification meeting', agenda: 'Inspect the visitor flow', location: 'Lab' };
  const notificationQueue = new QueueProducer();
  const enqueueApprovalReminder = jest.fn((visitId: string, stepId: string, em: EntityManager) =>
    notificationQueue.enqueueApprovalReminder(visitId, stepId, em));
  const checkinKey = randomUUID();
  const visitorName = `E2E Visitor ${checkinKey}`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [require('../src/app.module').AppModule] })
      .overrideProvider(QueueProducer).useValue({
        enqueueApprovalReminder,
        enqueueInvite: async () => undefined,
        enqueueScreening: async () => undefined,
        enqueueCheckInNotification: notificationQueue.enqueueCheckInNotification.bind(notificationQueue),
        enqueueCheckOutNotification: notificationQueue.enqueueCheckOutNotification.bind(notificationQueue),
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
    const workspace = await request(app.getHttpServer()).get('/v1/auth/me').set('Authorization', `Bearer ${at}`).expect(200);
    const selected = workspace.body.branches.find((branch: any) => branch.id === 'branch-blr')
      .hosts.find((option: any) => option.value === 'user-host-ravi');
    expect(selected.employeeCode).toBe('EMP-0005');
    const res = await request(app.getHttpServer())
      .post('/v1/visits')
      .set('Authorization', `Bearer ${at}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        branchId: 'branch-blr', hostUserId: 'user-host-ravi', hostEmployeeId: selected.employeeCode, meeting, source: 'WALK_IN', visitorType: 'Auditor',
        identityEvidence: [evidence, evidence], vehicleNo: 'ka 01-ab 1234', companions: [{ fullName: ' Companion One ', email: 'companion@example.test', phone: '+919111111176', nationality: 'IN', visitorType: 'Pilot' }],
        visitor: { fullName: visitorName, email: checkinKey + '@example.test', phone: `+91${Date.now().toString().slice(-10)}`, company: 'TestCo', division: 'Flight Test' },
        scheduledStart: new Date().toISOString(),
        scheduledEnd: new Date(Date.now() + 2 * 3600e3).toISOString(),
      })
      .expect(201);
    expect(res.body.qrToken).toMatch(/^v2\|/);
    expect(res.body.passes).toHaveLength(2);
    expect(res.body.passes[0]).toMatchObject({ personIndex: 0, name: visitorName, visitorType: 'Auditor' });
    expect(res.body.passes[1]).toMatchObject({ personIndex: 1, name: 'Companion One', visitorType: 'Pilot' });
    expect(res.body.passes[1].qrToken).not.toBe(res.body.passes[0].qrToken);
    expect(res.body.visit.status).toBe('PENDING_APPROVAL');
    expect(res.body.visit).toMatchObject({ vehicleNo: 'KA 01-AB 1234', noOfPersons: 2, visitorType: 'Auditor' });
    expect(await app.get(DataSource).query(
      'SELECT person_index AS personIndex, full_name AS fullName, email, phone, nationality, visitor_type AS visitorType FROM visit_companions WHERE visit_id=?',
      [res.body.visit.id],
    )).toEqual([{ personIndex: 1, fullName: 'Companion One', email: 'companion@example.test', phone: '+919111111176', nationality: 'IN', visitorType: 'Pilot' }]);
    const captures: { marker: string }[] = await app.get(DataSource).query(
      'SELECT HEX(LEFT(face, 7)) AS marker FROM visit_identity_evidence WHERE visit_id=? ORDER BY person_index',
      [res.body.visit.id],
    );
    expect(captures).toHaveLength(2);
    if (process.env.IDENTITY_DATA_KEY) expect(captures.every(row => row.marker === '4841542D494401')).toBe(true);
    created = res.body;
  });

  it('rejects missing or malformed identity images for walk-ins', async () => {
    const body = {
      branchId: 'branch-blr', hostUserId: 'user-host-ravi', hostEmployeeId: 'EMP-0005', source: 'WALK_IN',
      meeting, visitor: { fullName: 'Unverified visitor', email: 'unverified@example.test', phone: '+919000000111' },
      scheduledStart: new Date().toISOString(), scheduledEnd: new Date(Date.now() + 3600000).toISOString(),
    };
    const register = () => request(app.getHttpServer()).post('/v1/visits').set('Authorization', 'Bearer '+at);
    await register().send(body).expect(422);
    await register().send({ ...body, companions: [{ fullName: 'Missing companion evidence', email: 'companion@example.test' }], identityEvidence: [evidence] }).expect(422);
    await register().send({ ...body, identityEvidence: [{ ...evidence, face: 'data:image/jpeg;base64,AAAA' }] }).expect(422);
  });

  it('scopes the directory and authorizes identity images by branch or current assignment', async () => {
    const routes = request(app.getHttpServer());
    const directory = (token: string, branchId: string) => routes.get('/v1/visits/directory')
      .query({ branchId, search: visitorName }).set('Authorization', 'Bearer '+token);
    const result = await directory(guard, 'branch-blr').expect(200);
    expect(result.body.rows[0]).toMatchObject({ id: created.visit.id, evidenceCount: 2, visitorType: 'Auditor', visitor: visitorName });
    await directory(guard, 'branch-nsk').expect(403);
    await directory(host, 'branch-blr').expect(403);
    const path = '/v1/visits/' + created.visit.id + '/identity/1/government-id';
    await routes.get(path).expect(401);
    await routes.get(path).set('Authorization', 'Bearer '+host).expect(403);
    await routes.get(path).set('Authorization', 'Bearer '+approver).expect(200)
      .expect('Content-Type', /image\/jpeg/).expect('Cache-Control', 'private, no-store');
    await routes.get('/v1/visits/' + created.visit.id + '/identity/0/face').set('Authorization', 'Bearer '+guard).expect(200).expect('Content-Type', /image\/jpeg/);
    await routes.get('/v1/visits/' + created.visit.id + '/identity/0/government-id').set('Authorization', 'Bearer '+guard).expect(200).expect('Content-Type', /image\/jpeg/);
    await routes.get(path).set('Authorization', 'Bearer '+guard).expect(200);
  });

  it('blocks both walk-in gate paths until the branch approver decides', async () => {
    const routes = request(app.getHttpServer());
    const qr = { qrToken: created.qrToken, gateId: 'gate-blr-main' };
    await routes.post('/v1/checkin/qr').set('Authorization', 'Bearer '+guard).send(qr).expect(403);
    await routes.post('/v1/checkin/manual').set('Authorization', 'Bearer '+guard)
      .send({ visitId: created.visit.id, gateId: qr.gateId }).expect(403);
    const pending = await routes.get('/v1/approvals/pending?branchId=branch-blr').set('Authorization', 'Bearer '+approver).expect(200);
    const superToken = (await routes.post('/v1/auth/login').send({ email: 'super.admin@hal.example.com', password: 'Dev@12345' }).expect(200)).body.accessToken;
    const superPending = await routes.get('/v1/approvals/pending?includeTracked=true').set('Authorization', 'Bearer '+superToken).expect(200);
    expect(superPending.body.find((row: any) => row.visitId === created.visit.id)).toMatchObject({ visitor: visitorName, canDecide: false });
    await routes.get('/v1/approvals/pending?includeTracked=true').set('Authorization', 'Bearer '+host).expect(403);
    await routes.get('/v1/approvals/pending?includeTracked=true').set('Authorization', 'Bearer '+admin).expect(403);
    const step = pending.body.find((row: any) => row.visitId === created.visit.id);
    expect(pending.body.some((item: { visitId: string }) => item.visitId === created.visit.id)).toBe(true);
    const decide = (token: string) => routes.post(`/v1/approvals/${step.id}/decide`)
      .set('Authorization', 'Bearer '+token).send({ decision: 'APPROVED' });
    await decide(admin).expect(403);
    expect(step).toMatchObject({ visitor: visitorName, evidenceCount: 2, starts: expect.any(String), ends: expect.any(String) });
    await decide(approver).expect(200);
    await routes.get('/v1/visits/'+created.visit.id+'/identity/0/face')
      .set('Authorization', 'Bearer '+approver).expect(403);
  });

  it('prints per-person passes after approval and before check-in', async () => {
    const routes = request(app.getHttpServer());
    const leadPrint = await routes.post('/v1/checkin/qr/pass').set('Authorization', 'Bearer '+guard)
      .send({ qrToken: created.passes[0].qrToken, gateId: 'gate-blr-main', personIndex: 0 }).expect(200);
    expect(leadPrint.body.badgeHtml).toContain(visitorName);
    const companionPrint = await routes.post('/v1/checkin/qr/pass').set('Authorization', 'Bearer '+guard)
      .send({ qrToken: created.passes[1].qrToken, gateId: 'gate-blr-main', personIndex: 1 }).expect(200);
    expect(companionPrint.body.badgeHtml).toContain('Companion One');
    expect(companionPrint.body.badgeHtml).toContain('Pilot');
    expect(companionPrint.body.badgeNo).toBe(leadPrint.body.badgeNo + '-2');
    const review = await routes.post('/v1/checkin/qr/review').set('Authorization', 'Bearer '+guard)
      .send({ qrToken: created.passes[1].qrToken }).expect(200);
    expect(review.body.scannedPerson).toMatchObject({ personIndex: 1, name: 'Companion One', visitorType: 'Pilot' });
  });

  it('blocks approved legacy walk-ins with missing evidence, then checks in with complete evidence', async () => {
    const db = app.get(DataSource);
    const [companion] = await db.query('SELECT * FROM visit_identity_evidence WHERE visit_id=? AND person_index=1', [created.visit.id]);
    await db.query('DELETE FROM visit_identity_evidence WHERE visit_id=? AND person_index=1', [created.visit.id]);
    try {
      const denied = await request(app.getHttpServer()).post('/v1/checkin/qr')
        .set('Authorization', 'Bearer '+guard).send({ qrToken: created.qrToken, gateId: 'gate-blr-main' }).expect(403);
      expect(denied.body.message).toBe('A face photo and government ID are required for every walk-in visitor');
    } finally {
      await db.query('INSERT INTO visit_identity_evidence (visit_id, person_index, face, government_id) VALUES (?,?,?,?)',
        [created.visit.id, 1, companion.face, companion.government_id]);
    }
    const res = await request(app.getHttpServer())
      .post('/v1/checkin/qr')
      .set('Authorization', `Bearer ${guard}`)
      .set('Idempotency-Key', checkinKey)
      .send({ qrToken: created.qrToken, gateId: 'gate-blr-main', gadgets: [
        { personIndex: 0, name: 'Gate Laptop', serialNumber: 'GATE-LAPTOP-01', picture: sampleImage },
        { personIndex: 1, name: 'Gate Tablet', serialNumber: 'GATE-TABLET-02', picture: sampleImage },
      ] })
      .expect(200);
    expect(res.body.status).toBe('CHECKED_IN');
    const directoryAfterGateCapture = await request(app.getHttpServer()).get('/v1/visits/directory')
      .query({ branchId: 'branch-blr', search: visitorName }).set('Authorization', 'Bearer '+guard).expect(200);
    expect(directoryAfterGateCapture.body.rows[0].gadgets).toEqual([
      expect.objectContaining({ personIndex: 0, name: 'Gate Laptop', serialNumber: 'GATE-LAPTOP-01', picture: sampleImage }),
      expect.objectContaining({ personIndex: 1, name: 'Gate Tablet', serialNumber: 'GATE-TABLET-02', picture: sampleImage }),
    ]);
    expect(res.body.badgeHtml).toContain('<div class="category">Auditor</div>');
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
      .send({ qrToken: created.qrToken, gateId: 'gate-blr-main', gadgets: [
        { personIndex: 0, name: 'Gate Laptop', serialNumber: 'GATE-LAPTOP-01', picture: sampleImage },
        { personIndex: 1, name: 'Gate Tablet', serialNumber: 'GATE-TABLET-02', picture: sampleImage },
      ] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ visitId: created.visit.id, status: 'CHECKED_IN' });
  });

  it('persists emergency roll-call and scopes changes by role and branch', async () => {
    const routes = request(app.getHttpServer());
    const prefix = '/v1/checkin/emergency/branch-blr/presence';
    const update = (token: string, accounted: boolean) => routes.post(`${prefix}/${created.visit.id}/accounted`)
      .set('Authorization', 'Bearer '+token).send({ accounted });
    await update(host, true).expect(403);
    await update(guard, true).expect(200, { accounted: true });
    const onSite = await routes.get(prefix).set('Authorization', 'Bearer '+guard).expect(200);
    expect(onSite.body.find((row: any) => row.visit_id === created.visit.id)).toMatchObject({ accounted: 1, persons: 2 });
    await update(guard, false).expect(200, { accounted: false });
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
    const departures = await request(app.getHttpServer()).get('/v1/checkin/emergency/branch-blr/departures')
      .set('Authorization', 'Bearer '+guard).expect(200);
    expect(departures.body).toContainEqual(expect.objectContaining({ visit_id: created.visit.id, checkedOutAt: expect.any(String) }));
    const times = departures.body.map((row: { checkedOutAt: string }) => row.checkedOutAt);
    expect(times).toEqual([...times].sort().reverse());
    await request(app.getHttpServer()).get('/v1/checkin/emergency/branch-nsk/departures')
      .set('Authorization', 'Bearer '+guard).expect(403);
  });

  it('returns only the authorized workspace and rejects other role workflows', async () => {
    const home = await request(app.getHttpServer()).get('/v1/auth/me').set('Authorization', 'Bearer '+host).expect(200);
    expect(home.body.branches.find((branch: any) => branch.id === 'branch-blr').hosts).toEqual([]);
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
        visitor:{fullName: 'Repeat visitor',email: 'repeat@example.test',phone,division}}).expect(201);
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

  it('replays a committed visit after its Redis receipt disappears and serializes parallel requests', async () => {
    const key = randomUUID();
    const input = {
      branchId: 'branch-blr', hostUserId: 'user-host-ravi', hostEmployeeId: 'EMP-0005', source: 'PRE_REG',
      visitor: { fullName: 'Visit receipt regression ' + key, phone: '+919876543210', email: key + '@example.test' },
      meeting, scheduledStart: new Date().toISOString(), scheduledEnd: new Date(Date.now() + 3600000).toISOString(),
    };
    const create = (body = input) => request(app.getHttpServer()).post('/v1/visits')
      .set('Authorization', 'Bearer '+host).set('Idempotency-Key', key).send(body);
    const first = await Promise.all([create(), create()]);
    const committed = first.find(response => response.status === 201);
    expect(committed).toBeDefined();
    expect(first.every(response => [201, 409].includes(response.status))).toBe(true);

    const db = app.get(DataSource);
    const [count] = await db.query('SELECT COUNT(*) AS total FROM visitors WHERE email=?', [input.visitor.email]);
    expect(Number(count.total)).toBe(1);
    const scope = ['tenant-hal', 'user-host-ravi', 'POST', '/v1/visits', key];
    await redisClient.del('idem:' + createHash('sha256').update(JSON.stringify(scope)).digest('hex'));
    const cached = await create().expect(201);
    expect(cached.body.visit.id).toBe(committed!.body.visit.id);
    await create({ ...input, scheduledEnd: new Date(Date.now() + 7200000).toISOString() }).expect(422);
    const [visits] = await db.query('SELECT COUNT(*) AS total FROM visits WHERE visitor_id=?', [committed!.body.visit.visitorId]);
    expect(Number(visits.total)).toBe(1);
  });

  it('blocks entry until the correct reviewers approve every declared gadget', async () => {
    const visitor = { fullName:'Approval fixture', email: 'approval@example.test', phone:'+919'+String(Date.now()).slice(-9) };
    const body = {
      branchId:'branch-blr', hostUserId:'user-host-ravi', hostEmployeeId:'EMP-0005',
      source:'PRE_REG', approvalPolicy:'HOST_THEN_APPROVER', meeting, visitor,
      scheduledStart: new Date().toISOString(), scheduledEnd: new Date(Date.now()+3600000).toISOString(),
      gadgets:[{name:'Laptop',serialNumber:'SER-01',picture:'data:image/jpeg;base64,/9j/2Q=='},{name:'Tablet',serialNumber:'SER-02',picture:'data:image/jpeg;base64,/9j/2Q=='}],
      vehicleNo: 'KA-02-BB-1234', companions: [{ fullName: 'Test Companion', email: 'test-companion@example.test' }],
    };
    const routes = request(app.getHttpServer());
    const auth = (token: string) => 'Bearer '+token;
    await routes.post('/v1/visits').set('Authorization',auth(host)).send({...body,hostEmployeeId:'WRONG'}).expect(403);
    await routes.post('/v1/visits').set('Authorization',auth(host)).send({...body, vehicleNo:'invalid#'}).expect(400);
    await routes.post('/v1/visits').set('Authorization',auth(host)).send({...body, companions:[{ fullName:'  ' }]}).expect(400);
    const pass = (await routes.post('/v1/visits').set('Authorization',auth(host)).send(body).expect(201)).body;
    expect(pass.visit.status).toBe('PENDING_APPROVAL');
    const superToken = (await routes.post('/v1/auth/login').send({ email: 'super.admin@hal.example.com', password: 'Dev@12345' }).expect(200)).body.accessToken;
    const allApprovals = () => routes.get('/v1/approvals/pending?includeTracked=true').set('Authorization', auth(superToken)).expect(200);
    expect((await allApprovals()).body.find((item: any) => item.visitId === pass.visit.id)).toMatchObject({ approvalStage: 'HOST', canDecide: false });
    expect(await app.get(DataSource).query(
      'SELECT person_index AS personIndex, full_name AS fullName, email, phone, nationality, visitor_type AS visitorType FROM visit_companions WHERE visit_id=?',
      [pass.visit.id],
    )).toEqual([{ personIndex: 1, ...body.companions[0], phone: null, nationality: null, visitorType: 'General' }]);
    const directory = await routes.get('/v1/visits/directory').query({ branchId: 'branch-blr', search: visitor.fullName })
      .set('Authorization', auth(guard)).expect(200);
    expect(directory.body.rows.find((row: { id: string }) => row.id === pass.visit.id))
      .toMatchObject({ gadgetCount: 2, gadgetNames: ['Laptop', 'Tablet'], gadgets: [
        { name: 'Laptop', serialNumber: 'SER-01', picture: 'data:image/jpeg;base64,/9j/2Q==' },
        { name: 'Tablet', serialNumber: 'SER-02', picture: 'data:image/jpeg;base64,/9j/2Q==' },
      ] });
    const scan = () => routes.post('/v1/checkin/qr').set('Authorization',auth(guard)).send({qrToken:pass.qrToken,gateId:'gate-blr-main'});
    await scan().expect(403);
    const pending = (token: string) => routes.get('/v1/approvals/pending?branchId=branch-blr').set('Authorization',auth(token)).expect(200);
    expect((await pending(approver)).body.some((item: any) => item.visitId === pass.visit.id)).toBe(false);
    const step = (await pending(host)).body.find((item: any) => item.visitId === pass.visit.id);
    const decide = (id: string, token: string, gadgetsReviewed = false) => routes.post('/v1/approvals/'+id+'/decide')
      .set('Authorization',auth(token)).send({decision:'APPROVED',gadgetsReviewed});
    const remind = (token?: string) => {
      const req = routes.post('/v1/approvals/visits/'+pass.visit.id+'/remind');
      return token ? req.set('Authorization',auth(token)) : req;
    };
    await remind().expect(401);
    await remind(host).expect(403);
    enqueueApprovalReminder.mockRejectedValueOnce(new Error('Queue unavailable'));
    await remind(guard).expect(503);
    expect((await pending(host)).body.find((item: any) => item.id === step.id).remindedAt).toBeNull();
    enqueueApprovalReminder.mockClear();
    await Promise.all([remind(guard), remind(guard)]).then(responses => {
      expect(responses.map(response => response.status).sort()).toEqual([202, 409]);
    });
    expect(enqueueApprovalReminder).toHaveBeenCalledTimes(1);
    expect(enqueueApprovalReminder).toHaveBeenCalledWith(pass.visit.id, step.id, expect.anything());
    const [outbox] = await app.get(DataSource).query(
      "SELECT COUNT(*) AS total FROM notification_outbox WHERE visit_id=? AND step_id=? AND job_type='approval.remind'",
      [pass.visit.id, step.id],
    );
    expect(Number(outbox.total)).toBe(1);
    const reminderQueue = (await pending(host)).body;
    expect(reminderQueue[0]).toMatchObject({ id: step.id, remindedAt: expect.any(String) });
    await decide(step.id,approver).expect(403);
    await decide(step.id,host).expect(200);
    expect((await allApprovals()).body.find((item: any) => item.visitId === pass.visit.id)).toMatchObject({ approvalStage: 'APPROVER', canDecide: false });
    const next = (await pending(approver)).body.find((item: any) => item.visitId === pass.visit.id);
    expect(next).toMatchObject({ remindedAt: expect.any(String), vehicleNo: body.vehicleNo, noOfPersons: 2, companions: body.companions });
    await remind(guard).expect(202);
    expect(enqueueApprovalReminder).toHaveBeenLastCalledWith(pass.visit.id, next.id, expect.anything());
    expect(next.requiresGadgetReview).toBe(true);
    expect(next.meeting.location).toBe('Lab');
    await decide(next.id,approver).expect(409);
    await decide(next.id,approver,true).expect(200);
    const preview = await routes.post('/v1/checkin/qr/review').set('Authorization',auth(guard)).send({qrToken:pass.qrToken}).expect(200);
    expect(preview.body).toMatchObject({ vehicleNo: body.vehicleNo, noOfPersons: 2, companions: body.companions });
    await remind(guard).expect(409);
    expect(preview.body.gadgets[0].serialNumber).toBe('SER-01');
    await routes.post('/v1/checkin/qr/arrival').set('Authorization', auth(guard)).send({
      qrToken: pass.qrToken, gateId: 'gate-blr-main', identityEvidence: [evidence, evidence],
      gadgets: [
        { personIndex: 0, name: 'Gate Camera', serialNumber: 'GATE-CAMERA-01', picture: sampleImage },
        { personIndex: 1, name: 'Visitor Tablet', serialNumber: 'GATE-TABLET-02', picture: sampleImage },
      ],
    }).expect(200);
    const afterGateCapture = await routes.get('/v1/visits/directory').query({ branchId: 'branch-blr', search: visitor.fullName })
      .set('Authorization', auth(guard)).expect(200);
    expect(afterGateCapture.body.rows.find((row: any) => row.id === pass.visit.id)).toMatchObject({
      gadgetCount: 4,
      gadgets: expect.arrayContaining([
        expect.objectContaining({ personIndex: 0, name: 'Gate Camera', serialNumber: 'GATE-CAMERA-01', picture: sampleImage }),
        expect.objectContaining({ personIndex: 1, name: 'Visitor Tablet', serialNumber: 'GATE-TABLET-02', picture: sampleImage }),
      ]),
    });
    await routes.post('/v1/checkin/'+pass.visit.id+'/checkout').set('Authorization',auth(guard)).expect(200);
  });

  it('denies a rejected walk-in and records the rejection', async () => {
    const routes = request(app.getHttpServer());
    const visitor = { fullName: 'Rejected ' + visitorName, phone: '+12015550123', nationality: 'US', email: `foreign-${checkinKey}@example.com` };
    const response = await routes.post('/v1/visits').set('Authorization', 'Bearer '+at).send({
      branchId: 'branch-blr', hostUserId: 'user-host-ravi', hostEmployeeId: 'EMP-0005', source: 'WALK_IN',
      identityEvidence: [evidence], meeting, visitor, scheduledStart: new Date().toISOString(), scheduledEnd: new Date(Date.now()+3600000).toISOString(),
    }).expect(201);
    const { visit, qrToken } = response.body;
    const review = await routes.post('/v1/checkin/qr/review').set('Authorization', 'Bearer '+guard).send({ qrToken }).expect(200);
    expect(review.body.fields).toContainEqual({ key: 'nationality', submitted: 'US', stored: 'US', match: true });
    await routes.post('/v1/visits').set('Authorization', 'Bearer '+at).send({
      branchId: 'branch-blr', hostUserId: 'user-host-ravi', hostEmployeeId: 'EMP-0005', source: 'WALK_IN',
      meeting, visitor: { ...visitor, nationality: 'GB' }, scheduledStart: new Date().toISOString(),
      scheduledEnd: new Date(Date.now()+3600000).toISOString(),
    }).expect(422);
    const pending = await routes.get('/v1/approvals/pending?branchId=branch-blr').set('Authorization', 'Bearer '+approver).expect(200);
    const step = pending.body.find((row: any) => row.visitId === visit.id);
    await routes.post(`/v1/approvals/${step.id}/decide`).set('Authorization', 'Bearer '+approver)
      .send({ decision: 'REJECTED' }).expect(200);
    await routes.post('/v1/checkin/qr').set('Authorization', 'Bearer '+guard)
      .send({ qrToken, gateId: 'gate-blr-main' }).expect(403);
  });

  it('filters approval history by date and reviewer', async () => {
    const routes = request(app.getHttpServer());
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const history = (token: string, params = {}) => routes.get('/v1/approvals/history').set('Authorization', 'Bearer '+token)
      .query({ branchId: 'branch-blr', from: date, to: date, search: visitorName, ...params });
    const response = await history(approver, { status: 'APPROVED' }).expect(200);
    expect(response.body).toMatchObject({ total: 2, approved: 1, rejected: 1, rows: [
      { visitId: created.visit.id, status: 'APPROVED', visitor: visitorName },
    ] });
    const hostResult = await history(host).expect(200);
    expect(hostResult.body.rows).toEqual([]);
    await history(approver, { branchId: 'branch-nsk' }).expect(403);
    await history(approver, { from: 'wrong' }).expect(400);
  });

  it('lists host-approved pre-registrations (which have no approval step) in approval history', async () => {
    const routes = request(app.getHttpServer());
    const name = `Host approved ${checkinKey}`;
    const schedule = { scheduledStart: new Date().toISOString(), scheduledEnd: new Date(Date.now() + 3600000).toISOString() };
    const registered = (await routes.post('/v1/visits').set('Authorization', 'Bearer ' + host)
      .send({ branchId: 'branch-blr', hostUserId: 'user-host-ravi', hostEmployeeId: 'EMP-0005', meeting, source: 'PRE_REG', ...schedule,
        visitor: { fullName: name, email: 'host-approved@example.test', phone: '+919' + String(Date.now()).slice(-9) } }).expect(201)).body;
    const steps = await app.get(DataSource).query('SELECT id FROM approval_steps WHERE visit_id=?', [registered.visit.id]);
    expect(steps).toEqual([]); // the premise of the bug: HOST_ONLY creates no step
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const history = (token: string, params = {}) => routes.get('/v1/approvals/history').set('Authorization', 'Bearer ' + token)
      .query({ branchId: 'branch-blr', from: date, to: date, search: name, ...params });
    const asAdmin = await history(admin).expect(200);
    expect(asAdmin.body).toMatchObject({ total: 1, approved: 1, rejected: 0, rows: [
      { visitId: registered.visit.id, status: 'APPROVED', visitor: name },
    ] });
    expect(asAdmin.body.rows[0].reviewer).toEqual(expect.any(String));
    const asHost = await history(host).expect(200); // hosts may review their own decisions
    expect(asHost.body.rows).toEqual([expect.objectContaining({ visitId: registered.visit.id })]);
    expect((await history(admin, { status: 'REJECTED' }).expect(200)).body.rows).toEqual([]);
  });

  it('pre-approves a Super Admin pre-registration hosted by the admin, who must give their own employee ID', async () => {
    const routes = request(app.getHttpServer());
    const superToken = (await routes.post('/v1/auth/login').send({ email: 'super.admin@hal.example.com', password: 'Dev@12345' }).expect(200)).body.accessToken;
    const schedule = { scheduledStart: new Date().toISOString(), scheduledEnd: new Date(Date.now() + 3600000).toISOString() };
    const body = (employeeId: string, extra: object = {}) => ({ branchId: 'branch-blr', hostEmployeeId: employeeId, meeting, source: 'PRE_REG', ...schedule,
      visitor: { fullName: 'Super admin guest ' + checkinKey, email: 'super-guest@example.test', phone: '+919' + String(Date.now()).slice(-9) }, ...extra });
    const create = (payload: object) => routes.post('/v1/visits').set('Authorization', 'Bearer ' + superToken).send(payload);
    await create(body('EMP-0005')).expect(403); // another employee's ID is not accepted
    await create(body('')).expect(400);          // the employee ID is mandatory
    const created = (await create(body('emp-0001', { approvalPolicy: 'APPROVER_ONLY', assignedApproverId: 'user-approver-blr' })).expect(201)).body;
    expect(created.visit.status).toBe('APPROVED'); // pre-approved: no approver was applied
    expect(created.hostName).toBe('V. Sharma (Super Admin)');
    const stored = await app.get(DataSource).query('SELECT host_user_id AS host FROM visits WHERE id=?', [created.visit.id]);
    expect(stored).toEqual([{ host: 'user-super' }]);
    expect(await app.get(DataSource).query('SELECT id FROM approval_steps WHERE visit_id=?', [created.visit.id])).toEqual([]);
    // Other roles still have to be the host themselves.
    await routes.post('/v1/visits').set('Authorization', 'Bearer ' + host)
      .send(body('EMP-0005', { hostUserId: 'user-host-meera' })).expect(403);
  });

  afterAll(async () => {
    await app?.close();
    redisClient.disconnect();
  });
});
