# EXCELLENCE_GAP_ANALYSIS.md

**Date:** 2026-08-16 · **Baseline:** [PRE_EXCELLENCE_BASELINE.md](PRE_EXCELLENCE_BASELINE.md) (`pre-excellence-baseline` @ `bc936db`, 381/381 tests)
**Goal:** 90 → 98+. This document separates what engineering can close from what is blocked on external inputs, so no score is ever claimed without evidence.

---

## 1. Externally blocked — cannot be closed by code alone

These need an action only the owner can take. Each is **built and waiting**, not missing.

| Blocker | What's already built | What's needed | Dimension held down |
|---|---|---|---|
| **Oanda credentials absent** (`OANDA_API_KEY` unset, `MARKET_DATA_FX_PROVIDER` unset → still Twelve Data) | Oanda v20 streaming adapter, provider abstraction, failover chain, health scoring, telemetry panel | A free Oanda practice account; 3 env vars; one redeploy | **Market Data 80.** Cannot honestly exceed ~85 while FX median tick gap is ~2s. Prompt explicitly forbids scoring 95 with 2–4s delays |
| **No Sentry DSN** (`SENTRY_DSN` empty) | `captureException` wired throughout, global handlers, structured logging | A Sentry project DSN (free tier) | **Reliability.** Error aggregation has no destination |
| **No physical devices** | Responsive layouts, mobile terminal views, mobile-keyboard-aware inputs | Real iPhone/Android hardware, or a BrowserStack-class account | **Mobile UX.** Prompt explicitly forbids scoring 95 without physical testing. Viewport-emulation testing is achievable and will be done — it is not the same claim |
| **No staging environment** | — | A non-prod stack to restore backups into | **Migration Safety / DR.** Restore drill cannot be run against production |
| **No load-test infrastructure** | — | Isolated environment; load-testing prod would endanger live traders | **Reliability.** 1k/5k/10k connection tests deferred |

**Consequence:** a genuine 98 overall is unreachable until at least Oanda + Sentry are provisioned. Everything else in this program is engineering-closable and will be closed.

## 2. Engineering-closable gaps, in the priority order given

### P1 — Admin rule control (Admin Control 85 → target 97)
The single largest named gap. Missing: post-provision rule editing, `AccountRuleOverride` records, an effective-rule view (global → product → override), bulk operations, admin account timeline, global search.

### P1 — Financial integrity (P&L Accuracy 92, Migration Safety 90)
Missing: formal append-only `LedgerEntry`. Balance is currently *reconstructable* from trades + audited admin actions and continuously checked by the reconciliation worker, but is not a first-class immutable ledger with reversal-only correction.

### P1 — Payout / KYC integrity
Missing: KYC entirely (state machine, encrypted document handling, admin review, `KYC_REQUIRED` payout reason code). Payout needs an explicit pre-request calculator and lifecycle timeline; idempotency exists but deserves dedicated adversarial tests.

### P2 — Transparency (Platform Transparency 90 → 97)
Missing: trader-visible **account timeline**. All underlying events already exist (audit log, notifications, certificates, lifecycle links) — they have never been assembled into one chronological, trader-facing view. Highest trust-per-effort item in the program.

### P2 — UI/UX (82 → target 96)
Needs: design-system formalization (typography scale incl. tabular numerals for all money, spacing scale, component consolidation), rule visualization as progress cards rather than prose, dashboard information architecture.

### P2 — Mobile (78 → capped ~90 without hardware)
Needs: viewport matrix testing 320–768, mobile terminal/order-sheet ergonomics, overflow and layout-shift elimination.

### P2 — Performance
Achievable: database index audit, N+1 elimination, query-shape review. Not achievable: 10k-connection load test.

### P3 — Polish
Accessibility (contrast, focus states, labels, ARIA), transactional email audit, repository-wide TODO/FIXME/mock sweep, dead-UI elimination.

## 3. Honest scoring constraints adopted for this program

1. Market Data will not exceed **85** until a streaming provider is live and measured.
2. Mobile UX will not exceed **90** without physical-device testing.
3. Reliability will not exceed **92** without an error-aggregation destination and a load test.
4. Migration Safety will not exceed **95** without a tested restore drill.
5. Any dimension whose evidence is "code exists" rather than "verified in production" stays where it is.

## 4. Execution order

1. Admin rule editor + override model + effective-rule view *(P1, largest gap)*
2. Formal ledger + reconciliation against derived balance *(P1, financial integrity)*
3. KYC system + payout integrity V2 *(P1)*
4. Account timeline, trader + admin *(P2, highest trust value)*
5. Reliability: correlation IDs, ops health dashboard, synthetic checks *(P1 partial)*
6. UI/UX + mobile: design system, rule cards, viewport matrix *(P2)*
7. Performance: index audit *(P2)*
8. Polish: accessibility, emails, quality sweep *(P3)*
9. Re-score with evidence → `PROP_FIRM_PRODUCTION_READINESS_REPORT_V2.md`

Rule Zero applies throughout: the 381-test baseline may only grow, and every invariant in the baseline document must still hold at the end.
