# PRE_EXCELLENCE_BASELINE.md

**Captured:** 2026-08-16 · **Git checkpoint tag:** `pre-excellence-baseline` at `bc936db`
**Purpose:** Rule Zero. Immutable record of verified-working behavior before the 90→98 excellence program. Any regression against this document is unacceptable.

## 1. Test baseline
`381 passed (381)` across `59` test files. Zero skips, zero known-failing. Backend typecheck and lint clean; frontend typecheck, lint and production build clean.

## 2. Production state at capture
- `/api/health` → `{"success":true,"status":"ok"}`
- `/api/status/public` → overall `operational`; Trading API, Authentication, Database operational; FX/metals "market closed" (weekend — correctly not reported as an outage); crypto 6/6 symbols live.

## 3. Schema inventory (27 models)
AdLead, AdminUser, ApiKey, AuditLog, Candle, Certificate, ChallengePlan, ContactMessage, Coupon, DeviceSession, EquitySnapshot, FraudSignal, IpLog, Notification, Payment, Payout, PayoutCertificate, PhaseClearanceCertificate, Position, Referral, RiskScore, RuleViolation, SupportTicket, SystemSetting, Trade, TradingAccount, User.

## 4. API surface (22 mounts)
`/api/` auth · users · accounts · pricing · challenges · payments · trading · market-data · payouts · notifications · settings · risk-engine · fraud-engine · rule-engine · api-keys · referrals · certificates · contact · leads · analytics · support · status

## 5. Background jobs (6)
accountScaling (monthly-gated, daily check) · dailyRollover (00:00 UTC) · fraudSweep (15 min) · pendingOrderExpiry · reconciliation (10 min) · weekendHoldingCheck

## 6. Risk-engine invariants that MUST NOT regress
1. Breach evaluation runs per price tick and on every trade close, equity-based, never dependent on a page refresh.
2. Breach transition is an atomic `active → breached` CAS; the loser of a concurrent evaluation produces **no** side effects.
3. Breach force-closes all open positions, records a RuleViolation, notifies trader + admin, writes an audit entry.
4. Daily loss measured against `dayStartEquity`; total loss static from `initialBalance` (trailing mode opt-in only).
5. Rule-set snapshot is embedded per account at provision and is **never** retroactively tightened. Absent field = legacy behavior, on every rule added since 2026-08.

## 7. Trading-execution invariants that MUST NOT regress
1. Buy fills at ask / sell at bid; exits reversed. Never mid-price.
2. Settlement paths refuse stale quotes (`getFreshQuote`) and unpriceable conversion rates (null, never a guessed 1).
3. PnL credited via atomic `$inc` gated on a status CAS — no double-credit under concurrency.
4. `clientOrderId` idempotency; per-account `withKeyedMutex` serialization on placeOrder.
5. Negative-balance floor at zero, applied conditionally so concurrent floors can't double-apply.
6. Minimum-holding gate applies to trader-initiated closes only; SL/TP/margin/breach/admin exits always retain authority.
7. Hedging gate (accounts with `hedgingAllowed === false`) rejects same-symbol opposite direction incl. pending, inside the account mutex.
8. Symbol/aggregate lot caps enforced per-order AND across simultaneous open+pending positions.

## 8. Account-lifecycle invariants that MUST NOT regress
1. Passing a phase provisions a NEW account; the passing account locks read-only as `passed` and keeps its full history.
2. The `active → passed` claim with a `successorAccountId`-absence guard is the idempotency key — concurrent evaluations can never mint two successors.
3. Successor starts at nominal account size (evaluation profit does not carry) and inherits the **lineage's** rule-set snapshot.
4. Lineage links `originAccountId` / `previousAccountId` / `successorAccountId` form a walkable chain.
5. Pending orders on the passing account are cancelled at lock time.
6. Phase-clearance certificates belong to the account that earned them; the funded certificate belongs to the new funded account.

## 9. Financial-integrity invariants that MUST NOT regress
1. Admin balance changes go through the audited adjustment path (amount/reason/actor/before/after) — never a raw write.
2. Refund double-counting guarded by refund-id dedupe + atomic `$inc` CAS.
3. Reconciliation worker (10 min) checks flat-book equity==balance, HWM≥equity, baseline freshness, balance-vs-last-trade (skipping legitimately audited admin moves) — **report-only**, never silent correction.
4. Public payout certificates require a backing paid payout; arbitrary certificate creation is structurally impossible.

## 10. Integration configuration at baseline
| Integration | State |
|---|---|
| Market data FX/metals | Twelve Data (`MARKET_DATA_FX_PROVIDER` **unset**) |
| Market data crypto | Binance streaming |
| `OANDA_API_KEY` | **not set** — streaming adapter built but inactive |
| `SENTRY_DSN` | **not set** — capture code present, no destination |
| Payments | Stripe + Razorpay (live) |
| Email | SMTP configured |

## 11. Rollback procedure
`git checkout pre-excellence-baseline` restores the exact verified state. No destructive migrations exist in this baseline; all schema additions to date are additive-optional, so a code rollback alone is sufficient — no data restore required.
