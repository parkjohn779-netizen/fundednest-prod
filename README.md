# FundedNest

A production-ready proprietary trading firm platform: public website, client dashboard, trading terminal, admin dashboard, payments, rule engine, and fraud engine. Built as a MERN-stack monorepo (MongoDB, Express, React/Next.js, Node.js) in TypeScript.

> The readiness scores in the older root-level reports are out of date. The current state of the platform is in [docs/audit/PLATFORM_AUDIT_2026-11.md](docs/audit/PLATFORM_AUDIT_2026-11.md).

## Stack

- **Frontend**: Next.js 16 (App Router), TypeScript, Tailwind CSS v4, Zustand, React Hook Form + Zod, Socket.IO client, TradingView Advanced Charts, Recharts
- **Backend**: Node.js, Express, TypeScript, Mongoose, Socket.IO, BullMQ + Redis, Zod validation
- **Database**: MongoDB
- **Payments**: Razorpay Checkout + webhooks (all prices shown in USD; converted to INR only at the point of charge, since Razorpay settles in INR). Stripe is kept only to refund/track historical pre-cutover payments.
- **Market data**: pluggable provider (mock tick generator by default; OANDA / Twelve Data / Polygon adapters included)
- **Deployment**: Docker, Docker Compose, Nginx

## Monorepo layout

```
propfirm/
  backend/     Express API — see backend/src/modules for one folder per domain
  frontend/    Next.js app — (site) public pages, (auth) login/register, dashboard/, admin/
  nginx/       Reverse proxy config
  docker-compose.yml
```

## Backend module map

`auth, users, admins (via AdminUser model), accounts, challenges, pricing, payments, trading, market-data, rule-engine, risk-engine, fraud-engine, payouts, notifications, audit, settings`

Each module under `backend/src/modules/<name>` follows `*.service.ts` (business logic) / `*.controller.ts` / `*.routes.ts` / `*.validation.ts` (Zod schemas).

---

## Local setup

### Prerequisites

- Node.js 20+
- MongoDB running locally (or a connection string to any MongoDB instance)
- Redis running locally (for BullMQ jobs — daily rule-engine rollover, periodic fraud sweep)

### 1. Install dependencies

```bash
npm install --workspaces
```

### 2. Configure environment

```bash
cp backend/.env.example backend/.env
cp frontend/.env.local.example frontend/.env.local
```

Edit `backend/.env`:
- `MONGO_URI` — your MongoDB connection string
- `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` — any random 32+ char strings for local dev
- `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` — from your Razorpay test dashboard (leave blank to run without payments)
- `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` — legacy, only needed if you still have pre-cutover Stripe payments to refund
- `MARKET_DATA_PROVIDER=mock` — works with zero external API keys. Set to `oanda` / `twelvedata` / `polygon` / `hybrid` and fill the matching keys to use a live feed.

### 3. Seed the database

```bash
npm run seed --workspace=backend
```

Creates: a super admin (`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` in `.env`, defaults `admin@fundednest.in` / `ChangeMe123!` — **change this immediately**), all 15 pricing/challenge plans matching the FundedNest pricing table, and default add-on pricing settings.

### 4. Run

```bash
npm run dev:backend    # http://localhost:4000
npm run dev:frontend   # http://localhost:3000
```

Visit `http://localhost:3000`. Log into `/admin` with the seeded admin to provision a trading account for a trader, or register a trader account and buy a challenge (requires Razorpay keys) from `/pricing`.

### 5. Tests

```bash
npm run test:backend
```

Runs the full suite (rule engine, fraud engine, payout logic, payment webhook idempotency, payment → account-creation integration) against an in-memory MongoDB — no external services required.

### 6. End-to-end tests

```bash
npm run seed:e2e --workspace=backend   # once, creates the funded-account fixture trader
npm --prefix frontend run e2e          # headless
npm --prefix frontend run e2e:ui       # interactive UI mode
```

Requires the backend running against a real, seeded database (see steps 1-4 above) — these tests exercise the real API, not mocks. First run also needs browser binaries: `npx --prefix frontend playwright install chromium`.

A `globalSetup` step logs in the seeded admin and a `priya.trader@example.com` / `TestPass123!` fixture trader once via the API and reuses that session across every test that needs auth (`storageState`), rather than each test logging in through the UI — this is both the idiomatic Playwright pattern and the only way a full run stays under the auth endpoint's rate limit (20 requests/15min, same limit real users are protected by). If you see `RATE_LIMITED` errors, either wait 15 minutes or restart the backend (`authRateLimiter`'s in-memory store resets on process restart).

---

## Trading terminal charting

The terminal runs the real **TradingView Advanced Charts** library (a separately licensed product from TradingView — not npm-installable). It is currently committed under `frontend/public/charting_library` (see `docs/audit/PLATFORM_AUDIT_2026-11.md` on the licence question). To replace it:

1. Drop your licensed `charting_library/` folder's contents into `frontend/public/charting_library/` (needs `charting_library.js`, `charting_library.d.ts`, `datafeed-api.d.ts`, and the `bundles/` folder at minimum).
2. Copy `charting_library.d.ts` and `datafeed-api.d.ts` into `frontend/src/types/charting_library/` too (already done in this repo) — TypeScript needs them there since `public/` isn't compiled.
3. That's it — `frontend/src/components/terminal/TVChartContainer.tsx` loads the widget from `/charting_library/charting_library.js` at runtime, and `frontend/src/components/terminal/datafeed.ts` implements the full Datafeed JS API (`onReady`, `searchSymbols`, `resolveSymbol`, `getBars`, `subscribeBars`/`unsubscribeBars`) against our own backend — historical bars from `/api/market-data/candles/:symbol?resolution=` (supports `1`/`5`/`15`/`30`/`60`/`240`/`1D`, resampled server-side in `backend/src/modules/market-data/candleAggregator.ts` from a single stored 1-minute base series) and live bar updates from the `quote:tick` Socket.IO event.

Without the library folder present, the terminal page will fail to load the chart script (404) — everything else in the app is unaffected.

## Market data providers

Selected via `MARKET_DATA_PROVIDER` in `backend/.env`:

| Value | Requires | Notes |
|---|---|---|
| `mock` (default, development only) | nothing | Realistic random-walk tick generator per symbol. Production refuses to boot on it. |
| `oanda` | `OANDA_API_KEY`, `OANDA_ACCOUNT_ID` | Polls OANDA's pricing REST endpoint |
| `twelvedata` | `TWELVE_DATA_API_KEY` | **Real-time WebSocket** price stream (`wss://ws.twelvedata.com`), not REST polling — safe on free-tier rate limits. Historical bars are backfilled once on startup per symbol via Twelve Data's `/time_series` REST endpoint (1-minute bars, last 500), then the aggregator continues from live ticks. |
| `polygon` | `POLYGON_API_KEY` | Polls Polygon's forex snapshot endpoint (metals not supported by Polygon's forex API — falls back per-symbol) |
| `metaapi` | `META_API_TOKEN`, `META_API_ACCOUNT_ID` | Streams live quotes from a real MT4/5 account connected via [metaapi.cloud](https://metaapi.cloud) — mirrors whatever tick rate the broker's own MT4/5 server pushes (typically sub-second for majors), not throttled by a market-data-API rate limit. **Paid, metered per connected account** — requires an MT4/5 account (a free broker demo works) connected under MetaApi's "MT Accounts" first. |
| `hybrid` | same as `MARKET_DATA_FX_PROVIDER` (default `twelvedata`) | Crypto symbols (BTC/ETH/XRP/SOL/LTC/ADA) go straight to Binance's free public WebSocket (`wss://stream.binance.com`) — no key, no signup, updates on every top-of-book change (many times/sec for majors), far faster than any fx-oriented provider quotes crypto. Forex/metals go through whichever provider `MARKET_DATA_FX_PROVIDER` names (`twelvedata`, `oanda`, `polygon`, or `metaapi`). A crypto-only or fx-only outage degrades just that half — each leg reconnects independently. |

If the configured provider fails to **start** (e.g. missing key), the server falls back to the mock feed automatically. If it starts but the key is *invalid* (e.g. Twelve Data rejects the WebSocket handshake), it logs the provider's real error and retries with a 5s backoff indefinitely rather than crashing — quotes simply stay empty until a valid key is supplied.

## Execution provider abstraction

`backend/src/modules/trading/executionProvider.interface.ts` defines the contract used by the order execution service. Today the only implementation is `SimulatedExecutionProvider` (fills at the live mock/real quote). To connect a real broker (MT5/cTrader/DXtrade), implement the same interface and swap it in `execution.service.ts` — no other trading code needs to change.

---

## Docker deployment

```bash
cp backend/.env.example backend/.env   # fill in real secrets
docker compose up -d --build
```

This starts: MongoDB, Redis, the backend API (port 4000), the frontend (port 3000), and Nginx (port 80) reverse-proxying both. Seed the database once the containers are healthy:

```bash
docker compose exec backend npm run seed
```

## VPS deployment guide

> For the production Swarm setup, including moving to a new server, follow [docs/DEPLOY.md](docs/DEPLOY.md). The steps below describe the simpler Compose route.

1. **Provision a server** (Ubuntu 22.04+ recommended) with Docker and Docker Compose installed.
2. **Point DNS** at the server's IP for your domain.
3. **Clone the repo** and copy `backend/.env.example` → `backend/.env`, filling in production secrets (see checklist below).
4. **Set `NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_SOCKET_URL`** as build args (in your shell or a `.env` next to `docker-compose.yml`) to your public API domain, e.g. `https://api.yourdomain.com`.
5. **Bring up the stack**: `docker compose up -d --build`.
6. **Issue TLS certificates** (e.g. via `certbot` in standalone mode, or a sidecar), place `fullchain.pem`/`privkey.pem` in `nginx/certs/`, then uncomment the HTTPS `server` block in `nginx/nginx.conf` and the HTTP→HTTPS redirect, and `docker compose restart nginx`.
7. **Point your Razorpay webhook** endpoint at `https://api.yourdomain.com/api/payments/webhook/razorpay` (subscribed to `payment.captured`, `payment.failed`, `refund.processed`) and copy the webhook secret into `RAZORPAY_WEBHOOK_SECRET`.
8. **Seed the database**: `docker compose exec backend npm run seed`, then immediately log in as the seeded admin and change the password.
9. **Sync indexes** after any schema change: `docker compose exec backend npm run sync-indexes` (production runs with `autoIndex` disabled — see `backend/src/config/database.ts`).

---

## Staging environment

Staging is the same Docker stack pointed at isolated data and test-mode
keys, so deploys, migrations, and the backup/restore drill below can be
rehearsed without any risk to real trader accounts or money.

```bash
cp backend/.env.staging.example backend/.env.staging   # fill in real values
docker compose --env-file backend/.env.staging -p fundednest-staging up -d --build
```

The `-p fundednest-staging` flag namespaces the containers/volumes
separately from a production stack running on the same host. See
`backend/.env.staging.example` for what has to differ from production (own
database name, own JWT secrets, test-mode Razorpay keys, sandboxed SMTP).

---

## Backups & disaster recovery

`scripts/backup-mongo.sh` and `scripts/restore-mongo.sh` wrap `mongodump`/`mongorestore`.

```bash
# Back up (writes a timestamped, gzipped archive to ./backups):
MONGO_URI=mongodb://localhost:27017/fundednest ./scripts/backup-mongo.sh

# Restore into a scratch database, never the live one, by default:
./scripts/restore-mongo.sh backups/fundednest-<timestamp>.gz fundednest
```

- **Schedule** `backup-mongo.sh` as a daily cron job (or a sidecar container) on whatever host runs MongoDB, and **ship the output off-site** (S3, GCS, etc.) — a backup sitting on the same disk as the database it protects doesn't survive that disk failing.
- **`restore-mongo.sh` defaults to a differently-named database** (`fundednest_restore_drill`) rather than overwriting anything live, specifically so it's safe to run routinely, not just during an actual incident. Only pass a target URI matching the real database name when you're genuinely recovering from data loss.
- **Run the drill on a schedule, not just once.** A backup script nobody has restored from is a hypothesis, not a plan — quarterly is a reasonable minimum for a platform holding real account balances. Restore the latest backup, run `mongosh <target-uri> --eval 'db.getCollectionNames().forEach(n => print(n + ": " + db[n].countDocuments()))'`, and confirm counts look right against what you expect.

---

## Secrets management

A plain `.env` file on one server is fine for local dev; it's a liability in production — one leaked box leaks every secret at once, and there's no audit trail for who read what. The backend doesn't need to know which secrets manager you use, because they all work the same way: **inject real values into `process.env` before the process starts.** `backend/src/config/env.ts` reads from `process.env` directly and never assumes a `.env` file exists.

Pick one:

- **Doppler** — `doppler run -- npm start` (or set the equivalent `CMD` in the Dockerfile). Doppler pulls secrets at container start and injects them as env vars; no code changes needed.
- **Vault Agent** — run a Vault Agent sidecar that renders a `.env`-format file from Vault paths, then start the app with `--env-file` (Docker) pointing at that rendered file. The app still just reads `process.env`.
- **AWS Secrets Manager** — reference secrets directly in the ECS task definition's `secrets` block (not `environment`); ECS injects them into the container's env before your `CMD` runs.

Either way, production boots refuse to start if a secret still looks like the `.env.example` placeholder — see `findUnsafeProductionSecrets()` in `backend/src/config/env.ts` (unit tested in `envSecretsGuard.test.ts`). That catch is deliberately independent of *how* the secret got into `process.env`.

---

## Production checklist

- [ ] All secrets in `backend/.env` are unique, random, and not the `.env.example` placeholders (JWT secrets, cookie secret, DB credentials)
- [ ] `SEED_ADMIN_PASSWORD` changed immediately after first login (the account is created with `mustResetPassword` semantics enforced app-side for admin-provisioned traders, but the seed admin itself should be rotated manually)
- [ ] Razorpay is in **live mode** with live keys and a live webhook secret set, before accepting real payments
- [ ] `MARKET_DATA_PROVIDER` set to a real provider (`oanda`/`twelvedata`/`polygon`) if live pricing is required — `mock` is for demo/dev only
- [ ] `NODE_ENV=production` set on the backend (disables Mongoose `autoIndex`, tightens CORS to `CLIENT_URL`/`ADMIN_URL` only)
- [ ] `CLIENT_URL` / `ADMIN_URL` point at your real production domains (CORS and email links both depend on these)
- [ ] SMTP credentials configured (`SMTP_HOST`/`SMTP_USER`/`SMTP_PASS`) so credential emails actually send — without them the app logs a warning and no-ops
- [ ] TLS certificates installed and the HTTPS Nginx block enabled
- [ ] MongoDB and Redis are not exposed on public ports (remove the `27017`/`6379` port mappings in `docker-compose.yml` once other services only need the internal Docker network)
- [ ] Run `npm run sync-indexes --workspace=backend` after deploying
- [ ] Backups configured for the MongoDB volume

## Security checklist

- [ ] JWT access tokens are short-lived (`JWT_ACCESS_EXPIRES_IN=15m` default) with refresh rotation (`backend/src/modules/auth/auth.service.ts` revokes the used refresh token and issues a new one on every `/auth/refresh` call)
- [ ] Passwords hashed with bcrypt (`BCRYPT_SALT_ROUNDS`, default 12) — never logged or stored in plaintext
- [ ] Admin-provisioned accounts force a password reset on first login (`mustResetPassword`)
- [ ] Helmet is applied globally (`backend/src/app.ts`) for standard security headers
- [ ] Rate limiting is layered: per-route limiters in Express (`common/middleware/rateLimiter.ts`) plus an Nginx `limit_req` zone on `/api/auth/*`
- [ ] Razorpay webhook signature is verified against the raw request body (`payments.service.ts` → `handleRazorpayWebhook`, HMAC-SHA256 with `RAZORPAY_WEBHOOK_SECRET`) before any processing
- [ ] Webhook processing is idempotent by `event.id` and payment status (see `payments.service.ts` and the `paymentWebhook.test.ts` integration tests)
- [ ] All admin mutations (provisioning, suspensions, refunds, payout approvals, fraud reviews, settings changes) write to the immutable `AuditLog` collection (writes to it are append-only — update/delete hooks throw)
- [ ] RBAC enforced via `requireRole()` middleware on every admin route; roles are carried in the JWT and validated server-side on every request, not trusted from the client
- [ ] IP + device fingerprint captured on login/register/trade and fed into the fraud engine's risk scoring
- [ ] CORS restricted to configured origins in production (`NODE_ENV=production` disables the permissive `localhost:*` dev allowance in `app.ts`)
- [ ] Secrets are only ever read from environment variables (`backend/src/config/env.ts`, Zod-validated at boot — the process refuses to start with missing/short secrets)

---

## Rule engine (summary)

Implemented in `backend/src/modules/rule-engine/*.rules.ts` (pure, unit-tested functions) orchestrated by `ruleEngine.service.ts`:

- One Step target: **10%** · Two Step Phase 1: **8%** · Phase 2: **5%**
- Daily loss: **5%**, equity-based against the day's starting equity
- Total loss: **10%**, absolute drawdown from initial balance
- Minimum trading days: **3**, no time limit
- Consistency rule: no single day may exceed **40%** of total profit counted toward the target
- News restriction (2-minute buffer, pluggable calendar provider), weekend holding restriction, lot-size consistency, and execution-abuse (latency/tick-manipulation) detection
- Every violation, equity change, and trade is written to `RuleViolation` / `Trade` / `AuditLog` with actor IP and device fingerprint

## Fraud engine (summary)

`backend/src/modules/fraud-engine/*`: IP/device logging, VPN/proxy/Tor lookup (pluggable — heuristic by default, `IPQUALITYSCORE_API_KEY` for a live feed), multi-account-same-IP/device detection, copy-trading and identical-trade-pattern correlation, abnormal frequency detection, a weighted 0–100 risk score with diminishing returns on repeated signals, and an admin review queue (`/admin/fraud-detection`).
