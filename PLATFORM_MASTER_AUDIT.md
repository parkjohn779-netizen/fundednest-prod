# PLATFORM_MASTER_AUDIT.md

**Date:** 2026-08-14 · **Scope:** Full-platform overhaul master prompt, mapped against the current codebase.
**Method:** This is a DELTA audit. The platform underwent a complete, evidence-based risk/trust/economics program this same week — findings and verification live in [PROP_FIRM_RISK_AUDIT.md](PROP_FIRM_RISK_AUDIT.md) and [PROP_FIRM_PRODUCTION_READINESS_REPORT.md](PROP_FIRM_PRODUCTION_READINESS_REPORT.md). Nothing below re-litigates what those documents already verify; this maps every requirement of the new master prompt to **already-real / newly-fixed / genuine gap**, and classifies the gaps.

---

## 1. Requirements already real (verified this week, not re-audited)

| Master-prompt requirement | Where it lives |
|---|---|
| Server-authoritative execution pipeline (auth → account → rules → risk → price → margin → execution → ledger → equity → re-risk) | `placeOrderCore` / `closePositionCore` — atomic CAS, per-account mutex, idempotent clientOrderId |
| Bid/ask-correct execution, no mid-price fills | Verified in code + tests |
| Stale-price protection (`MAX_TICK_AGE` per asset class, PRICE_STALE rejections) | `getFreshQuote` + settlement paths |
| Minimum holding 120s w/ countdown payload, all bypass paths closed, SL/TP/liquidation exempt | `positionExitPolicy.ts`, 8 tests, published copy |
| Exit-reason taxonomy (manual/sl/tp/margin_call/admin/account_breach) | `Position.closeReason` |
| Max lot / symbol caps / aggregate lots / split-order bypass prevention | `placeOrderCore` exposure gates, 7 tests |
| Static + trailing drawdown, daily loss vs equity, tick-time breach engine, breach persistence across restarts | rule engine + drawdown rules, breach state in DB |
| Scalping analytics (under-30/60/120s, medians, profit share, 0–100 score) | `scalpingAnalytics.service.ts` + admin panel |
| Rule-set versioning per account, never retroactive | Embedded `ruleSet` snapshot at provision; every new rule uses absent-means-legacy semantics |
| Market-data health telemetry (cadence percentiles, repeated-price ratio, ticks/min, stale flags) + admin panel | `tickTelemetry.ts` + risk-engine page. Provider-side timestamps unavailable from upstreams — documented honestly |
| Streaming market data (WS provider → cache → socket push; no DB transport, no polling) | Verified; Oanda streaming provider built, awaiting credentials |
| Economics dashboard (revenue, worst-case payout liability, cohorts, funnel) + Monte Carlo simulator | `/admin/economics` |
| Reconciliation worker (10-min invariant sweep, report-only, admin alerts) | `reconciliation.job.ts` — caught a real 22-night frozen baseline on its first sweep |
| Payout lifecycle + qualification with reason codes | payout rules/routes (requested → under_review → approved/rejected → paid) |
| Fraud/abuse engine (multi-account, device/IP clustering, review queue, no auto-accusation from weak signals) | fraud-engine module |
| Immutable audit logging on every sensitive action incl. admin force-actions | `AuditService` (verified against production repeatedly this week) |
| Trust layer: real legal pages, simulated-environment disclosure on every surface, no-refund policy, verifiable certificates at /verify | Site-wide, deployed 2026-08-13 |
| Admin force actions: suspend/freeze/restore, force-advance phase, resize via audited path, provisioning w/ per-account rule overrides, login-as-trader with reason | accounts/rule-engine admin routes |
| Security posture | Full-session security audits clean (authz/IDOR/injection/HMAC webhooks/timingSafeEqual/select:false secrets/rate limits/2FA) |

## 2. Fixed under this master prompt (new work, deployed)

| ID | Item | Status |
|---|---|---|
| M-1 | **Hedging unenforced** — opposite same-symbol positions were fully allowed on every account | ✅ `hedgingAllowed:false` on all new rule-set templates; `HEDGING_NOT_ALLOWED` gate in `placeOrderCore` covering open AND pending positions, race-safe inside the account mutex; published copy (challenges + FAQ); 6 tests incl. simultaneous-submission race; legacy accounts keep purchased terms |
| M-2 | Trust-content sweep | Agent sweep of the entire public site + dashboard for fabricated stats, fake testimonials, dead buttons, placeholder copy — findings and fixes tracked in section 3 / commit history |

## 3. Genuine gaps (the real remaining work), classified

| ID | Sev | Gap | Existing behavior | Expected behavior | Notes on approach |
|---|---|---|---|---|---|
| G-1 | **P1** | **Fresh-account-per-phase lifecycle** | `advanceAccountPhase` mutates the SAME account document (phase field flips; balance/history continue) | Passing a phase locks the old account read-only as PASSED and provisions a NEW account (fresh number, credentials, ledger, `originChallengeId` linkage), idempotently | Largest architectural change. Applies to passes AFTER deploy; historical accounts keep their current shape (their phase history is already in audit logs + phase clearance certificates). Reuses existing provisioning machinery. Needs: lifecycle service, idempotency key on the pass event, dashboard multi-account surfacing (already exists via account switcher), credentials email (exists), tests |
| G-2 | **P1** | **Admin balance adjustments are raw** | Admin can't adjust balance at all except resize (audited); no generic adjustment path | `ADMIN_ADJUSTMENT` with amount/reason/before/after recorded as an audited, atomic operation; UI in account console | Small, high-value. Atomic `$inc` + audit entry + notification |
| G-3 | P2 | **Support tickets** | Support = mailto links + contact form (stored, admin-readable) | Ticket entity w/ status/category/account linkage, threaded replies, admin console | Contact module is the seed; extend to threads |
| G-4 | P2 | **Public /status page** | None | Real telemetry only: API up, market-data feed state (already computed), payments reachable | Thin page over existing health surfaces; no fabricated uptime numbers |
| G-5 | P2 | **Admin rule-override editing UI** | Overrides only at provisioning time; post-provision rule edits require DB access | Per-account rule editor in admin console w/ old/new/reason audit per change | Backend: one PATCH endpoint validating against the same zod shapes; UI on trader detail page |
| G-6 | P2 | Trader performance analytics (win rate, profit factor, avg win/loss, hold distribution) | Trade history + equity curve exist; no aggregate stats | Stats panel on dashboard computed server-side | Read-only aggregation |
| G-7 | P3 | KYC flow | Not built; payouts reviewed manually | Document upload + admin verification gate on payout | Business decision on provider; manual review suffices at current volume |
| G-8 | P3 | WARNING/RESTRICTED intermediate account states | active/breached/suspended/frozen/passed/closed | Soft-warning state machine | Carried from prior audit backlog |
| G-9 | P3 | Formal append-only ledger collection | Balance reconstructable from trades + audited admin actions; reconciliation worker enforces | First-class LedgerEntry collection | G-2's adjustment entries are the first step |
| G-10 | P3 | Daily account snapshots | EquitySnapshot exists (equity curve); no full daily OHLC-of-account snapshot | DailyAccountSnapshot w/ start/end/high/low/realized/floating | Extends existing snapshot job |

## 4. Explicitly rejected items (with reasons)

- **Wholesale UI redesign**: The design system already exists (shared Card/Button/Input/Table/Badge/Modal components used consistently; dark/light theming; responsive). The "looks fake" complaint is addressed by the trust-content sweep (M-2) + real data everywhere, not by repainting. Piecemeal visual polish continues where specific pages fall short — a ground-up redesign would burn weeks for marginal trust gain and risk regressing a working, tested UI.
- **Hedging/scalping enforcement on existing accounts**: prohibited by the prompt's own Principle ("do not silently impose newly invented commercial restrictions retroactively"). Analytics cover legacy accounts; enforcement applies to new purchases.
- **"Migration engine" wholesale recomputation of existing accounts**: the reconciliation worker already validates the invariants continuously and flags discrepancies for documented review — a one-shot recompute-and-rewrite of balances is exactly the "silent financial rewrite" the prompt forbids. Discrepancies get case-by-case documented handling.

## 5. Execution order

1. ~~M-1 hedging~~ ✅ deployed · 2. M-2 trust sweep fixes (in flight) · 3. G-2 admin adjustments (small, high-value) · 4. G-1 fresh-account lifecycle (the big one) · 5. G-5 rule-override editor · 6. G-3/G-4 support + status · 7. G-6 performance analytics · 8. P3 backlog as capacity allows.
