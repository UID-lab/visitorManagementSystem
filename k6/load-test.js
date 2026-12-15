import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import image from './synthetic-evidence.js';

const base = __ENV.K6_BASE_URL || 'http://127.0.0.1:5173';
if (!/^http:\/\/(127\.0\.0\.1|localhost):[0-9]+$/.test(base) || __ENV.K6_ALLOW_FIXTURES !== 'yes')
  throw new Error('Use the disposable loopback fixture stack and set K6_ALLOW_FIXTURES=yes');

const completedVisits = new Counter('completed_visitor_flows');
const throttled = new Counter('throttled_requests');
const serverErrors = new Counter('server_error_responses');
const vus = Number(__ENV.K6_VUS || 5);
if (![5, 25, 50, 100].includes(vus)) throw new Error('Choose 5, 25, 50, or 100 VUs');
const branch = '/v1/checkin/emergency/branch-blr';
const password = __ENV.K6_FIXTURE_PASSWORD || 'Dev@12345';

// On Linux, bind VUs to separate loopback addresses to model independent
// clients while keeping the API's normal per-IP throttling active.
export const options = {
  vus, duration: __ENV.K6_DURATION || '2m',
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
  thresholds: { 'http_req_duration{ordinary:yes}': ['p(95)<500'], http_req_failed: ['rate<0.01'], checks: ['rate>0.99'], completed_visitor_flows: ['count>0'], iterations: ['count>0'] },
};

function recordStatus(response) {
  if (response.status === 429) throttled.add(1);
  if (response.status >= 500) serverErrors.add(1);
}

function post(path, data, token, expected, requestId) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (requestId) headers['Idempotency-Key'] = requestId;
  const response = http.post(base + path, data ? JSON.stringify(data) : null, { headers, timeout: '8s', tags: { name: path.replace(/\/[a-f0-9-]{36}\//, '/:id/') } });
  recordStatus(response);
  return check(response, { [path.split('/').pop() + ' status']: value => value.status === expected }) ? response.json() : null;
}
function get(path, token) {
  const response = http.get(base + path, { headers: { Authorization: 'Bearer ' + token }, timeout: '8s', tags: { ordinary: 'yes' } });
  recordStatus(response);
  check(response, { 'authorized read succeeds': value => value.status === 200 });
}
function login(email) {
  const auth = post('/v1/auth/login', { email, password }, null, 200);
  if (!auth?.accessToken) fail('Fixture login failed');
  return auth.accessToken;
}

export function setup() {
  throttled.add(0);
  serverErrors.add(0);
  return {
    run: Date.now().toString(36),
    host: login('host.ravi@hal.example.com'), guard: login('security.blr@hal.example.com'),
    admin: login('admin.blr@hal.example.com'), approver: login('approver.blr@hal.example.com'),
  };
}
export default function (data) {
  get(branch + '/presence', data.guard);
  const path = (__ITER + __VU) % 5;
  if (path === 0) {
    const id = data.run + '-' + __VU + '-' + __ITER;
    const created = post('/v1/visits', {
      hostUserId: 'user-host-ravi', hostEmployeeId: 'EMP-0005', branchId: 'branch-blr', source: 'PRE_REG',
      visitor: { fullName: 'Synthetic ' + id, email: id + '@example.test', phone: '+442071234567', nationality: 'GB' },
      meeting: { category: 'MEETING', subject: 'Synthetic capacity', agenda: 'Local performance test' },
      scheduledStart: new Date(Date.now() + 60_000).toISOString(), scheduledEnd: new Date(Date.now() + 3600_000).toISOString(),
    }, data.host, 201, 'visit-' + id);
    if (created?.qrToken) {
      const active = post('/v1/checkin/qr/arrival', {
        qrToken: created.qrToken, gateId: 'gate-blr-main', identityEvidence: [{ face: image, governmentId: image }],
      }, data.guard, 200, 'arrival-' + id);
      if (active && post('/v1/checkin/' + created.visit.id + '/checkout', null, data.guard, 200)) completedVisits.add(1);
    }
  } else if (path === 1) get('/v1/approvals/pending?branchId=branch-blr', data.approver);
  else if (path === 2) {
    const day = new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
    get('/v1/reports/branches/branch-blr/activity?from=' + day + '&to=' + day, data.admin);
  } else get('/v1/visits/directory?branchId=branch-blr', data.guard);
  sleep(1 + Math.random() * 2);
}
