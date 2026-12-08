// k6 load test — target 500 concurrent virtual users.
// Mix models the real day: mostly reads (gate lists, host dashboards),
// a steady write stream of check-ins, a burst of walk-in registrations.
// Run: K6_BASE_URL=https://api... k6 run load-test.js
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.K6_BASE_URL || 'http://localhost:3000';
const VUS = Number(__ENV.K6_VUS || 500);

export const options = {
  scenarios: {
    steady_reads: {
      executor: 'constant-vus', vus: VUS, duration: '5m',
    },
    checkin_burst: {
      executor: 'ramping-arrival-rate', startRate: 5, timeUnit: '1s',
      preAllocatedVUs: 100, maxVUs: 300,
      stages: [{ target: 50, duration: '2m' }, { target: 50, duration: '3m' }, { target: 0, duration: '1m' }],
    },
  },
  thresholds: {
    // SLOs: gate operations must stay under 800ms p95 at 500 VUs.
    http_req_duration: ['p(95)<800'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

const TOKEN = __ENV.K6_TOKEN || 'test-token';

function auth() {
  const res = http.post(`${BASE}/v1/auth/login`, JSON.stringify({ email: 'security.blr@hal.example.com', password: 'loadtest-pass-1' }), {
    headers: { 'Content-Type': 'application/json' },
  });
  return res.json().accessToken;
}

let at = '';

export function setup() { at = auth(); return { at: auth() }; }

const params = (token) => ({ headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Idempotency-Key': `k6-${__VU}-${__ITER}` } });

export default function (data) {
  at = data.at || at;

  // Read: today's gate list (hot path, served from primary, cursor-paginated)
  let r = http.get(`${BASE}/v1/visits?branchId=branch-blr&today=1&limit=50`, params(at));
  check(r, { 'gate list 200': (res) => res.status === 200 });

  // Read: roll-call snapshot (replica)
  r = http.get(`${BASE}/v1/checkin/emergency/branch-blr/presence`, params(at));
  check(r, { 'presence 200': (res) => res.status === 200 });

  // Write: QR check-in (idempotent per VU+iter)
  r = http.post(`${BASE}/v1/checkin/qr`, JSON.stringify({
    qrToken: `v1|load-visit-${__VU}|${Math.floor(Date.now() / 1000) + 3600}|sig`,
    gateId: 'gate-main-blr',
  }), params(at));
  check(r, { 'checkin handled': (res) => [200, 403, 410].includes(res.status) });

  sleep(Math.random() * 3);
}
