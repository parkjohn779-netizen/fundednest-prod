import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000/api';

export const options = {
  stages: [
    { duration: '30s', target: 20 }, // ramp up
    { duration: '1m', target: 50 }, // sustain
    { duration: '30s', target: 0 }, // ramp down
  ],
  thresholds: {
    http_req_duration: ['p(95)<800'],
    http_req_failed: ['rate<0.01'],
  },
};

export default function () {
  const email = `loadtest_${__VU}_${__ITER}_${Date.now()}@example.com`;

  const registerRes = http.post(
    `${BASE_URL}/auth/register`,
    JSON.stringify({ fullName: 'Load Test User', email, password: 'LoadTest123!' }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  check(registerRes, { 'register succeeded': (r) => r.status === 201 });

  sleep(1);

  const loginRes = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email, password: 'LoadTest123!' }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  check(loginRes, { 'login succeeded': (r) => r.status === 200 });

  const accessToken = loginRes.json('data.accessToken');
  if (accessToken) {
    const meRes = http.get(`${BASE_URL}/accounts/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    check(meRes, { 'accounts/me succeeded': (r) => r.status === 200 });
  }

  sleep(1);
}
