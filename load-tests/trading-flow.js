import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:4000/api';
const SYMBOLS = ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD'];

// Loaded once and shared read-only across all VUs - run
// `npm --prefix backend run seed:load-test` first to generate this file.
const accounts = new SharedArray('accounts', function () {
  return JSON.parse(open('./accounts.json'));
});

export const options = {
  stages: [
    { duration: '30s', target: 10 },
    { duration: '2m', target: Math.min(accounts.length, 50) },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<1000'],
    http_req_failed: ['rate<0.02'],
  },
};

function pickSymbol() {
  return SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)];
}

export default function () {
  const account = accounts[__VU % accounts.length];

  const loginRes = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email: account.email, password: account.password }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  const loggedIn = check(loginRes, { 'login succeeded': (r) => r.status === 200 });
  if (!loggedIn) return;

  const accessToken = loginRes.json('data.accessToken');
  const authHeaders = { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' } };

  // Place a market order.
  const orderRes = http.post(
    `${BASE_URL}/trading/orders`,
    JSON.stringify({ tradingAccountId: account.accountId, symbol: pickSymbol(), side: Math.random() > 0.5 ? 'buy' : 'sell', orderType: 'market', lotSize: 0.1 }),
    authHeaders,
  );
  check(orderRes, { 'order placed': (r) => r.status === 201 || r.status === 400 });

  sleep(1);

  // Read positions and history - the two most frequently polled endpoints in the real UI.
  const positionsRes = http.get(`${BASE_URL}/trading/accounts/${account.accountId}/positions`, authHeaders);
  check(positionsRes, { 'positions read': (r) => r.status === 200 });

  const historyRes = http.get(`${BASE_URL}/trading/accounts/${account.accountId}/history`, authHeaders);
  check(historyRes, { 'history read': (r) => r.status === 200 });

  // Close whatever's open.
  if (orderRes.status === 201) {
    const positionId = orderRes.json('data._id');
    const closeRes = http.post(`${BASE_URL}/trading/positions/${positionId}/close`, null, authHeaders);
    check(closeRes, { 'position closed': (r) => r.status === 200 });
  }

  sleep(1);
}
