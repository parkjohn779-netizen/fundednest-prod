# FundedNest platform audit — November 2026

**Date:** 2026-11-02 · **Commit audited:** `ef0fc12` · **Scope:** backend, frontend, nginx, Docker, CI, dependencies.

**Method:** five independent code reviews (security, trading, commerce, frontend, operations), each done without the repo's earlier reports, plus real tool runs. The highest-severity money findings were then re-traced by hand. Production was not touched, so anything that depends on production env values or database state is marked **check in production**.

**This report contains exploit detail. Treat it as confidential.**

## 1. Verdict

The code is well organised and passes its own checks, but it is **not ready to be trusted with money movement**. The earlier "90/100, all P0 and P1 resolved" claim (`PROP_FIRM_PRODUCTION_READINESS_REPORT.md`) is wrong for payouts and refunds.

| Check | Result |
|---|---|
| Backend tests | 505/505 pass (70 files) |
| TypeScript, ESLint | clean (2 lint warnings) |
| `npm audit --omit=dev` | **33 vulnerabilities: 3 critical, 11 high, 15 moderate, 4 low** |
| Frontend unit tests | none |
| E2E in CI | no |

The test suite is strong on races and weak on business rules. No test asks "should this payout be allowed at all?", which is where the worst findings are.

### What is genuinely solid

- PnL maths, bid/ask sides, JPY and cross conversion, margin.
- Compare-and-swap (CAS) guards on close, fill, breach and payment fulfilment; `clientOrderId` idempotency.
- Server-side pricing; no client-supplied amounts.
- IDOR protection, mass-assignment protection, CORS, CSRF posture.
- Webhook raw-body handling and timing-safe compares.
- Socket room ownership, and socket reconnect handling in the UI.
- Non-root containers, resource limits, SHA-tagged images.
- All frontend routes and API calls resolve.
- No real secrets found in git history (pattern search, not exhaustive).

## 2. Critical findings

| ID | Finding | Evidence | Scenario |
|---|---|---|---|
| **C1** | Webhooks are forgeable if a secret is empty | `env.ts:34,39` default `''`; not in `findUnsafeProductionSecrets`; route always mounted | **Reproduced:** stripe 16.12.0 `constructEvent` accepted an event signed with key `''`. A trader takes their `paymentId` from checkout, forges `checkout.session.completed`, gets a free account of any size. `fulfillCheckoutSession` never checks `provider`. **Check in production now.** |
| **C2** | Refunds and chargebacks don't revoke the account (four holes) | `payments.service.ts:302,308,434,216-222,488-553` | (a) Admin refund never suspends, and pre-recording the id makes the webhook skip too. (b) Suspends the original account, not the funded successor. (c) ₹100 rounding: $520 → ₹49,900 → $519.79, which fails `>= amount - 0.01`, so it stays "partial". (d) Dispute events are ignored. Pass, charge back the fee, still get paid. |
| **C3** | Payouts have no qualification gate | `payout.rules.ts:21-42` | Only status, phase, flag and amount are checked. No minimum days, consistency, KYC, cadence or fraud check, although the FAQ promises minimum days. |
| **C4** | Scaling creates withdrawable profit from nothing | `ruleEngine.service.ts:471-479`; same in `upgradeDowngradeAccount` | $110k on $100k with $5k paid has $0 available. After `$mul 1.25`, $137.5k on $125k has $1,250 available, with no trade. Repeats over 4 levels. |
| **C5** | One staff member can move money alone | `payout.service.ts:96,126`, `payout.routes.ts` | Any staff role can request a payout on any account to any destination (audited as the trader), then review and mark it paid. `markPaid` takes no payment reference. |
| **C6** | A stale quote drops positions out of equity, causing irreversible false breaches | `execution.service.ts:112-120` → `positionMonitor.ts:98-99` | $100k account, pair A +$4,000 with no tick for 15s, EURUSD −$3,500. True equity $100,500; computed $96,500; breached forever. The reverse hides real losses. |
| **C7** | No price-spike filter | `marketData.service.ts` `isSaneQuote` | One bad XAUUSD print (4000→3900) on 2 lots is −$20,000 and an unrecoverable breach, or a TP fill at the bad price. |
| **C8** | Vulnerable production dependencies | `npm audit` | next 16.2.12 has several critical advisories, including unauthenticated RCE in the image optimizer. proxy-addr 2.0.7 has IP spoofing (critical). Reachability varies; patch regardless. |
| **C9** | Money writes span documents with no transaction, and deploys can cut them | `closePositionCore.ts:53-101`, `server.ts:100-104` | Position closes, process dies before the `$inc`: PnL is lost, the CAS blocks a retry, and ledger and balance still agree, so reconciliation sees nothing. Shutdown relies on a 10s timer that races Swarm's 10s kill. |

## 3. High findings

### Money
| ID | Finding | Evidence |
|---|---|---|
| H1 | `markPaid` and `review` ignore account and user state; pays on breached or suspended accounts | `payout.service.ts:200-219` |
| H2 | Fraud engine detects but never blocks anything | `fraudEngine.service.ts` |
| H3 | Payout uses balance and ignores open losses | `payout.service.ts:101` |
| H4 | Paid but provisioning failed: no recovery; webhook retry returns 200 | `payments.service.ts:258-276` |
| H5 | Paid reset reactivates suspended, frozen and closed accounts; resets funded and passed accounts; leaves positions open; can take money then throw | `payments.service.ts:57-63`, `accounts.service.ts:781-811` |
| H6 | **Loss Protection is sold ($10) and does nothing** | `accounts.service.ts:827`, `billing/page.tsx:23` |
| H7 | Payout destination is unverified free text per request | `payout.validation.ts:7` |
| H8 | No KYC, sanctions, country, age or erasure controls, while paying out to crypto wallets | repo-wide |
| H9 | Ledger gaps: reset, pending-fill commission and payouts write no entry; paid profit stays in balance, contradicting the FAQ | `accounts.service.ts:787`, `execution.service.ts:505` |

### Trading
| ID | Finding | Evidence |
|---|---|---|
| H10 | Forex/metals can trade a stale Friday close on the legacy path | `marketData.service.ts:419-424` |
| H11 | 120s hold bypass: move TP to one tick from price | `orderValidation.util.ts`, `execution.service.ts:552` |
| H12 | Weekend holding is published as a rule; it is only a warning | `weekendHoldingCheck.job.ts:73-79` |
| H13 | Dead FX feed never fails over in hybrid mode while Binance ticks | `marketData.service.ts:695` |
| H14 | Breach force-close is never retried; pending orders aren't cancelled | `closePositionCore.ts:236-243` |
| H15 | Pass isn't crash-safe: `passed` with no successor, no repair | `accounts.service.ts:407-442` |
| H16 | Equity race (balance read before close lands) can produce a false breach | `execution.service.ts:104` |

### Access
| ID | Finding | Evidence |
|---|---|---|
| H17 | 2FA optional for staff; no step-up on money actions | `auth.service.ts:135` |
| H18 | `AdminUser.permissions` is decorative | never read |
| H19 | API keys survive password reset and logout-all | `apiKey.service.ts:81` |
| H20 | Logout never calls the server; refresh tokens live 30 days, including admins' | `Sidebar.tsx:79`, `AdminSidebar.tsx:91` |
| H21 | Two tabs log the trader out (single-use refresh, no cross-tab lock) | `lib/api.ts:84-102` |
| H22 | Any 429/5xx on refresh logs the user out | `lib/api.ts:102` |

### Operations
| ID | Finding | Evidence |
|---|---|---|
| H23 | Alerts reach only a dashboard; cron workers have no failure listener | `adminAlert.ts` |
| H24 | Indexes not built in production; sync script omits 6 models and can't run in the image | `database.ts:13`, `syncIndexes.ts` |
| H25 | Health and deploy checks only prove the process is alive; a failed verify doesn't roll back | `app.ts:100`, `ci.yml:204` |
| H26 | Production can boot on mock prices | `docker-stack.prod.yml:61`, `env.ts` |
| H27 | TradingView library is committed; README says it isn't | 2,277 tracked files |
| H28 | Frontend Sentry has no DSN; backend Sentry optional, no scrubbing | Dockerfile, stack |
| H29 | Backups: nothing schedules, ships or restore-tests them (**check Atlas**) | `scripts/` |

### Trust and legal
| ID | Finding | Evidence |
|---|---|---|
| H30 | Homepage says non-refundable "once you place your first trade"; policy says from payment. Cited "cancellation terms" don't exist | `Hero.tsx:45` |
| H31 | "Firm capital"/"our capital" vs terms saying everything is simulated | `Hero.tsx:31`, `Footer.tsx:47`, `layout.tsx:38`, `AuthVisualPanel.tsx` |
| H32 | "Cannot be revised… including by us" is false: admins can adjust balances | `FeatureGrid.tsx:33` |
| H33 | Payouts page overclaims; total covers last 50 only; outage renders as "honest zero" | `payouts/page.tsx`, `payoutsData.ts:18` |
| H34 | "90%" shown unqualified (base is 80%); stale "$200K across two scaling steps" | `StatsBar.tsx`, `ads/page.tsx:194` |
| H35 | No cookie consent; privacy policy omits GA, Pixel, Sentry and still names Stripe; GA is blocked by CSP, so funnel analytics are silently lost | `layout.tsx:119`, `next.config.ts` |
| H36 | Repeat checkout corrupts phone ("+91+91…"); about the fourth purchase fails | `checkout/[planId]/page.tsx:96-97,139-146` |

## 4. Medium and low findings

**Security:** login limiter locks out victims (junk attempts from anywhere); limiter is in-memory; TOTP replay; refresh reuse doesn't kill the family; no absolute session lifetime; `isEmailVerified` and `mustResetPassword` never enforced; outbound webhook SSRF via redirect; 5-digit enumerable certificate IDs and `verify` ignores `publiclyListed`; coupons have no per-user cap; `jwt.verify` lacks `algorithms`; JWT secrets not checked for being different; TOTP secrets in plaintext; regex from input; backup script echoes the Mongo URI; tokens in localStorage with permissive CSP.

**Trading:** reconciliation scans active accounts only and silences itself via its own audit rows; consistency rule can't trigger below `ceil(100/limit)` profitable days; violation flood (one row per tick on funded accounts); news rule skipped on pending fills and fails open; crypto staleness 90s; latency-abuse detector uses random numbers; one throw in `Promise.all` skips a tick's equity and rule checks; swap overcharge (9 units a week vs 7); `margin_call` never set; `maxAggregateLots` not set on any template; scaling job has no per-account try/catch; admin force-advance with open positions.

**Commerce:** hardcoded FX rate 96 and amounts under about $0.52 become ₹0; unpaid orders never expire; `payment.failed` fires on a retryable attempt; revenue stats drop partial refunds; `eligibleEstimated` overstates liability; referrals have no alt-account or $0 protection and no clawback; `SMTP_HOST` missing is a silent no-op in production; plaintext passwords in Redis job data.

**Operations:** AuditLog only partly immutable; no TTL or retention; unbounded admin queries; `uncaughtException` keeps running; Redis has no AOF or `maxmemory`; Node 20 is past end of life; floating base tags; dev dependencies in the image; nginx 1024 connections and rate limit on auth only; no migrations framework; no HTTP-level or route tests; zero tests for sockets, rate limiter, api-keys, users, risk-engine, pricing, settings, audit.

**Frontend:** reload changes selected account; terminal unmounts on any status event; duplicate `useAccounts` drops room membership; no change-password UI; unhandled rejections; `api.download` skips refresh; admin nav ignores role; modal has no focus trap; missing skip link, `aria-current`, `aria-invalid`; stale legal dates; old theme colours; unused `axios` and `date-fns`; template SVGs left in `public/`.

## 5. Fix plan

Each phase ends with tests, typecheck and lint.

| Phase | Theme | Findings |
|---|---|---|
| 0 | Boot guards and dependencies | C1, C8, H26 |
| 1 | Money in: refunds, disputes, resets, coupons | C2, H4, H5, FX edge cases |
| 2 | Money out: payout gate, staff separation, scaling, ledger | C3, C4, C5, H1, H3, H7, H9 |
| 3 | Trading integrity | C6, C7, H10, H11, H13, H14, H16 |
| 4 | Authentication and access | H17, H19, security mediums |
| 5 | Reliability and observability | C9 (partial), H23, H24, H25 |
| 6 | Frontend, trust copy, consent | H20–22, H30–36, frontend mediums |
| 7 | Final verification and docs | everything |

## 6. Decisions only the business can make

See section 7 for status once phases are complete.

- **Loss Protection (H6):** build it, or stop selling and refund buyers. Selling it unchanged is a consumer-law exposure.
- **KYC, sanctions, country blocking (H8):** choose a provider; take legal advice given crypto payouts.
- **Weekend holding (H12):** auto-flatten, breach, or drop the rule. Each changes customer terms.
- **Simulated vs "firm capital" wording (H31):** needs legal sign-off.
- **TradingView licence (H27):** check the contract, then decide on purging git history.
- **Mongo transactions (C9):** needs a change to the settlement path and a replica-set test harness.

## 7. Remediation status

All work is committed by phase on branch `audit/remediation`. **Nothing is pushed or deployed.**

### Final results

| Check | Before | After |
|---|---|---|
| Backend tests | 505 pass | **566 pass** (75 files, 61 new tests) |
| TypeScript, ESLint | clean | clean |
| `npm audit --omit=dev` | 3 critical, 11 high | **0 critical, 1 high** (zod, see open items) |
| Docker images | not tested | both build on Node 24; production boot guard confirmed inside the image |

Checked by hand in a real browser against a production build: two tabs refreshing an expired token at once both stay signed in; logout redirects, and the old token then fails with 401; logout reaches other tabs; analytics loads only after consent; TradingView chart and same-origin websocket work under the tightened CSP; change-password appears; Loss Protection is no longer offered.

### Fixed

| Phase | Findings | What changed |
|---|---|---|
| 0 | C1, C8, H26 | Boot refuses empty Razorpay secrets, mock prices and shared JWT secrets. Every signature path refuses an empty secret at request time. Stripe fulfilment requires a Stripe payment. Next, Sentry, axios, nodemailer, express and proxy-addr patched. |
| 1 | C2, H4, H5, H6 (sale only) | One reversal path for all refunds and disputes, suspending the whole lineage. Refunds compared in rupees. Razorpay and Stripe dispute events handled. Stuck paid orders retried automatically, with a unique index preventing a second account. Resets limited to active or breached accounts, flatten first, and write a ledger entry. Coupons limited per user. $0 purchases no longer earn referrals. Revenue stats net of refunds. Loss Protection taken off sale. |
| 2 | C3, C4, C5, H1, H3, H7 (flag only), H9 | Payout needs a flat book and published minimum days. Re-checked at approval and payment: account status, trader status, refund or dispute, fraud risk. Approver can't also pay. Staff can't request for traders. Payment reference mandatory. Paid profit now leaves the balance with all baselines moved, so a payout can't read as a loss. Scaling and resizing add capital only. Ledger gaps closed. Changed payout destinations are flagged. |
| 3 | C6, C7, H10, H11, H13 (alert), H14, H16, part of C9 | Positions valued at last-known price; no breach decided on incomplete equity; a closed market's last price counts as valid. Bad-print filter with gap confirmation. Closed-market fills blocked. Tight exits blocked during the hold window. Breaches cancel pending orders and retry closes. Settlement marker makes lost credits detectable. News rule applies to pending fills. Swap fixed to 7 days a week. One failure no longer aborts a tick. Violation flood fixed. |
| 4 | H17, H19, security mediums | Staff need 2FA for money actions. API keys revoked on password change, reset and logout-all, and creation notifies the owner. Login limiter counts failures per email and IP. TOTP codes single use. Refresh replay ends all sessions. Forced password reset enforced server-side. Webhook SSRF closed, including a found IPv6 bypass. Audit log fully immutable. Certificate IDs unguessable, names masked unless listed. JWT algorithm pinned. Regex input escaped. |
| 5 | H23, H24, H25, H28, part of C9 | Graceful shutdown that finishes in-flight work. Critical alerts go to Sentry and a webhook. Job failures alert. All indexes built on deploy, additively. Deploy verifies readiness and rolls back. Frontend Sentry wired, with form data scrubbed. Redis persistence. Node 24. Dev dependencies out of the image. Reconciliation no longer silences itself and checks settlement and stranded passes. |
| 6 | H20, H21, H22, H30–H36 | Real server logout. Cross-tab refresh lock. Only 401/403 logs a user out. Refund, capital, 90% and append-only claims corrected. Payouts page states what it shows, with a distinct outage state. Consent banner gates GA and the Pixel. Privacy policy updated. Phone corruption fixed. Reload keeps the selected account. Terminal no longer unmounts on status events. Room membership counted. Change-password UI. Admin nav follows role. Modal focus trap and scroll lock. Skip link, `aria-current`. |

### Required before deploying

The old server is being replaced. Follow [docs/DEPLOY.md](../DEPLOY.md) to set up the new one.

1. **Check production env.** `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` and `MARKET_DATA_PROVIDER` must be set to real values, or the new version will refuse to boot and Swarm will roll back. Also confirm whether `STRIPE_WEBHOOK_SECRET` was empty on the current live version; if so, C1 is exploitable today, and past Stripe-fulfilled payments need review.
2. **Enable staff 2FA**, or refunds, payouts and balance adjustments will return 403.
3. **Payouts run by one person.** `PAYOUT_ALLOW_SINGLE_OPERATOR` defaults to `true` in the production stack, so the approver can also pay. Set it to `false` when a second person joins. Staff still cannot pay out their own account.
4. **Subscribe to dispute events** in the Razorpay and Stripe dashboards.
5. **Add secrets:** `SENTRY_DSN`, `SENTRY_DSN_FRONTEND` (GitHub) and `ALERT_WEBHOOK_URL`.
6. **Warn algo traders:** the first password change revokes their API keys. Existing coupons now default to one use per trader; set `maxRedemptionsPerUser` for any that shouldn't.
7. **Have legal review the copy changes,** in particular "firm capital" to "simulated funded account" and the privacy policy.

### Behaviour changes for live accounts

- Payout debits apply only to payouts paid after deploy. Earlier paid payouts stay subtracted from available profit, as before.
- Payout minimum days and a flat book now apply to existing funded accounts. The minimum days were already published, but this was not enforced until now.
- Accounts already scaled keep their inflated profit. Fixing that would rewrite balances, so it needs a case-by-case review:

```js
db.tradingaccounts.find({ scalingLevel: { $gt: 0 } }, { accountNumber: 1, balance: 1, initialBalance: 1, scalingLevel: 1 })
```

### Still open

| Item | Why it isn't done |
|---|---|
| Tight SL/TP at order placement (H11) | Modify is closed; a tight exit set when opening isn't. A minimum distance would be a new published rule. |
| TradingView licence and git history (H27) | Check the contract. README corrected. |
| Backups (H29) | Confirm Atlas backups and test a restore. |
| Sanctions screening, country blocking, data erasure (H8) | Manual identity checks are in place. Screening and erasure need a provider and legal advice. |
| Staff permissions, 2FA re-prompt on money actions | Not needed while one person runs the platform. Revisit when staff join. |
| Redis order locks | Rate limits now use Redis. The per-account order mutex is still in-process: fine at one replica, required before scaling out. |
| Saved payout destinations with a cooldown | A changed destination now emails the trader and flags reviewers. A hold period would change customer terms. |
| Hardcoded FX rate, data retention periods | Business and legal choices. |
| Migrations framework | Nothing needs it yet; add it with the first real migration. |
| `uncaughtException` handling | Still logs and continues, to avoid crash loops until alerts show what fires. |

### Backlog hardening (branch `backlog/hardening`)

Upgraded zod to 4, which clears the last high-severity audit item. Added: optional encryption of new 2FA secrets (`FIELD_ENCRYPTION_KEY`; existing secrets keep working), a 90-day absolute session limit, account checks on the socket handshake, a block on non-super-admins suspending a super admin, a block on paying a referral reward when the sale was refunded or disputed or to oneself, a 5-minute cache on the risk-adjusted leaderboard, and HTTP-level access tests for the money routes.

### Verification batch (branch `backlog/verification`)

Rate limits now use Redis in production: tested against real Redis, the count is shared between instances, and with Redis down a request still passes in under 300 ms. Email verification added and required before requesting a payout, so **existing traders must verify before their next payout**; a completed password reset counts. Traders are emailed when a payout goes to a new destination. End-to-end tests now run in CI, without blocking deploys until they prove stable.

### Production readiness (branch `production-readiness`)

- **Weekend auto-close:** forex and metals positions on accounts that forbid weekend holding are closed at 20:45 UTC on Friday, with retries at 20:50 and 20:55. Crypto is untouched.
- **Loss Protection:** on sale again. During an evaluation, the first breach restarts the phase at its starting balance instead of failing it. Funded accounts are excluded. Past buyers get what they paid for.
- **Payout rules for accounts bought from now on:** at least $50, 14 days between payouts, and no single profitable day above 10% of the profit since the last payout, which means at least 10 profitable days per payout. Older accounts keep their terms, as the Terms promise.
- **KYC:** traders upload an identity document and proof of address, which are checked by their content and stored in the database. Staff review them in Identity Checks, with every viewing logged. A verified identity is required for every payout, including on existing accounts.
- **Atomic settlement (C9):** on Atlas, closing a position, crediting the balance and writing the trade and ledger now happen in one transaction. A test proves a failure part-way rolls everything back. Single-node databases (local and e2e) fall back to the previous behaviour, still covered by the settlement marker.

**Not browser-tested:** the Modal focus trap, mobile layouts, and Razorpay end to end. The Next dev server hung once during testing; the production build did not.
