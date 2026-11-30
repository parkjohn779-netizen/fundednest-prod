# Load Testing

Scripts for [k6](https://k6.io). k6 is a standalone binary, not an npm package -
install it first:

```bash
# macOS
brew install k6
# Linux / other: https://grafana.com/docs/k6/latest/set-up/install-k6/
```

## Scripts

| Script | What it exercises |
|---|---|
| `public-read.js` | Unauthenticated marketing endpoints (`/pricing`, `/payouts/public`, `/health`) — the paths a CDN/cache would front in production. |
| `auth-flow.js` | Registration + login + `/accounts/me` — the signup funnel. |
| `trading-flow.js` | Place order → read positions/history → close position, against real seeded funded accounts. This is the most latency-sensitive path in the app. |

## Running

Point `BASE_URL` at whatever environment you're testing (defaults to
`http://localhost:4000/api`). Never run these against production without
warning whoever's on call — `trading-flow.js` and `auth-flow.js` both create
real database rows.

```bash
# Public/read-only and auth flows need nothing extra:
k6 run public-read.js
k6 run auth-flow.js

# trading-flow.js needs a pool of funded test accounts first:
npm --prefix ../backend run seed:load-test   # writes accounts.json here
k6 run trading-flow.js

# Against a deployed environment:
BASE_URL=https://api.staging.fundednest.com/api k6 run public-read.js
```

`accounts.json` is generated data (gitignored) — regenerate it whenever you
need a fresh pool, and never point `seed:load-test` at a production database
(it refuses to run when `NODE_ENV=production`).

## Reading results

k6 prints `p(95)` request duration and failure rate at the end of each run.
The thresholds baked into each script (`http_req_duration`, `http_req_failed`)
make the process exit non-zero if performance regresses, so these scripts
also work as a CI gate if you want to wire them in later.
