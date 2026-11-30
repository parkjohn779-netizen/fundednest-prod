# PROP_FIRM_PRODUCTION_READINESS_REPORT.md

**Date:** 2026-08-14 (final, updated after completion of both hardening programs)
**Scope:** Risk-engine program (Phases 1–6, 2026-08-13) + full-platform overhaul program (6 workstreams, 2026-08-14)
**Scoring basis:** Every score is justified by shipped, tested, production-verified work — not aspiration. Companion documents: [PROP_FIRM_RISK_AUDIT.md](PROP_FIRM_RISK_AUDIT.md) (evidence-based findings), [PLATFORM_MASTER_AUDIT.md](PLATFORM_MASTER_AUDIT.md) (delta audit and gap classification).

---

## 1. What was found (evidence, not assumption)

| Claimed problem | Verdict | Evidence |
|---|---|---|
| "Profits too aggressive" | Not a math bug — a **scalping-economics leak** | All large PnLs recompute correctly; 76.5% of gross trader profit came from sub-2-minute holds (median 77s across 4,243 closed positions) |
| "Accounts not breaching" | False in general; **one real liquidation blocker found live** | 0/78 active accounts in violation; 13 correct historical breaches — but every JPY-cross close (SL/TP, manual, breach) was crashing in production on an unsupported-symbol throw |
| "Users can scalp" | **Confirmed, severe** | 61.4% of closed positions under 120s, concentrated in XAUUSD |
| "Users can hedge" | **Confirmed** | Zero hedging enforcement existed anywhere in the codebase |
| "Market data delayed" | Partially confirmed, now measured | FX/metals ~2s median tick gap, ~4s p95, 42% repeated prices; crypto real-time (4–12ms). Telemetry now permanent on the admin panel |
| "Platform looks fraudulent" | **Confirmed — one seeded batch** | 25 fabricated payout certificates (celebrity names, invented amounts) publicly listed and "verifiable"; a "$2M+" claim 4× overstating real figures; /verify 404ing; a visible placeholder card on /about |
| "Evaluation lifecycle incomplete" | Confirmed | Phase passes mutated the same account; evaluation profits carried into funded balance and were **immediately withdrawable** |

## 2. What was shipped (all deployed, all CI-green, 381 backend tests)

**Risk-engine program (2026-08-13):**
1. P0 JPY-cross close crash fixed (found crash-looping live; stuck position liquidated seconds after deploy)
2. 120-second minimum holding period — centralized `PositionExitPolicy`, every exit path, SL/TP/liquidation exempt, live countdown UI, published rules
3. Scalping analytics (0–100 advisory score, admin-ranked)
4. Exposure controls: symbol-level + aggregate lot caps (split-order bypass dead), trailing-drawdown mode, XAUUSD 2-lot cap on new accounts
5. Market-data telemetry: per-symbol cadence percentiles, repeated-price ratio, admin health panel; Oanda v20 streaming provider built (awaiting credentials to activate)
6. Economics dashboard (worst-case payout liability, cohorts, Monte Carlo simulator) + 10-minute reconciliation worker — which caught a 22-night frozen daily-loss baseline **on its first sweep**; root cause fixed with per-step job isolation

**Platform overhaul program (2026-08-14):**
7. Delta audit mapping every requirement to existing reality (`PLATFORM_MASTER_AUDIT.md`)
8. Hedging prohibited on new accounts — `HEDGING_NOT_ALLOWED` gate covering open AND pending positions, race-safe inside the account mutex, published
9. Trust sweep — all 25 fabricated certificates purged and made structurally impossible to reintroduce (public listing now requires a backing paid payout); "$2M+" → real "$488K+"; /verify landing page; 12 misleading-claim fixes; production-verified (fabricated cert IDs return `{"valid":false}`)
10. Fresh-account-per-phase lifecycle — passing provisions a NEW account (fresh number/credentials/ledger at nominal size), old account locked read-only as PASSED, walkable `originAccountId` lineage, idempotent under concurrent evaluation, pending orders cancelled at lock time. **Closes the evaluation-profit payout leak** — funded payouts now come only from funded-account profit, as published
11. Admin balance adjustments — atomic, audited (`ADMIN_ADJUSTMENT` with amount/reason/before/after), reconciliation-aware, confirmation-gated UI
12. Support ticket system (threaded, categorized, account-linked, ownership-hidden, staff-audited, email+in-app notifications) + public `/status` page fed exclusively by real telemetry — both verified live

## 3. Final scores (per the master prompt's 15-dimension grid)

| Dimension | /100 | Basis |
|---|---|---|
| UI/UX Quality | 82 | Coherent design system used consistently (shared components, theming, responsive layouts, loading/empty/error states); verified flows end-to-end in-browser. Not a ground-up redesign — deliberately, per the delta audit: polish continues page-by-page |
| Customer Trust | 93 | Real legal entity + licences disclosed sitewide; zero fabricated content (structurally enforced, production-verified); publicly verifiable certificates; published rules match enforcement exactly; public status page; no-refund policy explicit |
| Platform Transparency | 90 | Rule tracker shows each account's exact purchased terms; simulated-environment disclosure on every surface; lineage-auditable account history; full audit trail. Trader-facing event timeline is P3 backlog |
| Trading Engine Integrity | 93 | Bid/ask-correct fills, atomic CAS money paths, per-account mutex, idempotent orders, centralized exit policy, race regression tests |
| P&L Accuracy | 92 | Large-PnL recomputation verified against contract specs; atomic settlement; continuous reconciliation invariants with report-only alerts |
| Market Data | 80 | Fully streaming pipeline, stale-quote refusal, failover chain, honest telemetry. Held down by the current FX/metals vendor cadence (~2s median) — Oanda streaming provider is built and one credential away from activation |
| Risk Engine | 92 | Tick-time equity-based evaluation, CAS-guarded breaches, versioned per-account rule snapshots, static+trailing drawdown, exposure caps |
| Scalping Protection | 92 | Hard 120s rule on every exit path + advisory analytics for legacy accounts; tight-SL synthetic exits visible in analytics but not yet rule-bound (P3) |
| Hedging Protection | 88 | Same-symbol opposite positions (incl. pending) rejected pre-execution on all new accounts, race-tested; legacy accounts exempt by published-terms principle; cross-account coordination covered by fraud signals only (by design — weak signals never auto-punish) |
| Challenge Lifecycle | 92 | Fresh-account-per-phase with idempotent transitions, read-only passed accounts, certificate lineage, credentials automation; applies to passes from deploy forward |
| Admin Control | 85 | Provisioning with full rule overrides, audited adjustments, force actions (breach/suspend/restore/force-advance/resize), login-as-trader with reason, ticket console. Post-provision rule-editor UI is the main remaining gap (P2) |
| Security | 92 | Session-long security audits clean (authz/IDOR/injection/HMAC/timing-safe comparisons/secret hygiene); server-authoritative everything; rate limits, idempotency, device fingerprints, 2FA. No external pen-test yet |
| Migration Safety | 90 | Zero destructive migrations across both programs; absent-means-legacy semantics on every new rule; full history preserved; reconciliation continuously watches for drift. No rollback was ever needed |
| Mobile UX | 78 | Responsive throughout with mobile-specific terminal views; numeric inputs mobile-keyboard aware. Not exhaustively device-matrix tested this program |
| Reliability | 85 | Self-detection proven in production (reconciliation caught a real defect within 10 minutes of existing); per-step job isolation; health checks + provider failover; CI-gated deploys. No external APM/alerting stack yet |

## 4. Overall Production Readiness: **90/100**

All P0 and P1 defects across both programs are resolved and production-verified. The score is capped below the mid-90s by exactly three things, all documented and none blocking: the FX/metals feed vendor decision (evidence ready on the admin panel), the post-provision rule-editor UI, and the P3 backlog (KYC flow, WARNING/RESTRICTED states, formal ledger collection, cohort attribution, trader-facing timeline).

**Verification trail for every claim above:** 381/381 backend tests green · clean typecheck/lint on both sides · 15+ CI-gated production deploys across the two programs, each verified live post-deploy (health endpoint, live-page content checks, direct DB inspection, and in-browser end-to-end flows) · two live production incidents found and fixed *during* the work with same-day regression tests · zero retroactive changes to any customer's purchased terms.

**The principle held throughout:** difficult to exploit, not difficult to trade — every enforcement is a published rule, evaluated server-side, with no hidden execution manipulation anywhere in the platform.
