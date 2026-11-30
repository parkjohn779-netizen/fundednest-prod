# PROP_FIRM_RISK_AUDIT.md

**Date:** 2026-08-13 · **Auditor:** Principal-engineer review (code + live production data)
**Method:** Every claim below is grounded in either (a) direct production database queries run 2026-08-13, (b) production log analysis, or (c) code inspection with file references. Nothing is assumed from the problem statement without verification.

---

## 1. Verdicts on the four claimed problems

### Problem 1 — "Users are generating profits too aggressively" → **NOT CONFIRMED as a calculation bug; CONFIRMED as a scalping-economics problem**

Production data (78 active accounts, 4,243 closed positions):

- Top account: +31.8% over 23 days ($5k two-step, phase 1). Second: +22.6% in 6.9 days. No account shows impossible velocity (e.g. +100%/day).
- The 8 largest single-trade PnLs ($820–$1,330) are all XAUUSD at 0.4–3 lots. Recomputed against contract size (100 oz) and actual gold ranges, every one is arithmetically plausible. **No evidence of contract-size, tick-value, conversion, or double-credit errors.**
- Where the profit really comes from: see Problem 3. 76% of all gross trader profit comes from sub-2-minute holds. The platform's economics leak is *scalping against instant, slippage-free simulated fills* — not broken math.

Existing protections verified in code: bid/ask-correct fills (buy@ask/sell@bid, exits reversed), server-side pricing only, atomic `$inc` PnL settlement with CAS status transitions ([closePositionCore.ts](backend/src/modules/trading/closePositionCore.ts)), idempotent `clientOrderId`, per-account order mutex, commission on open/close, stale-quote refusal in every settlement path.

### Problem 2 — "Accounts are not breaching" → **NOT CONFIRMED in general; ONE real liquidation-blocking bug found and fixed**

- Query: zero of 78 active accounts currently violate their own daily-loss or total-loss limits.
- 13 accounts have breached historically (latest 2026-08-11, all `daily_loss_breach`), with reasons, timestamps, force-closed positions, and audit entries — the breach path works and is exercised.
- Breaches are evaluated server-side on every price tick via the position monitor and on every trade close ([ruleEngine.service.ts](backend/src/modules/rule-engine/ruleEngine.service.ts), positionMonitor) — not dependent on page refresh. Equity-based (floating) loss is part of the evaluation (`checkDailyLoss(equity, dayStartEquity)`).
- **P0 found (live incident, fixed in `d53d6ec`):** closing any JPY-quoted cross (GBPJPY/EURJPY) crashed on a synthetic `JPYUSD` conversion probe because the hybrid market-data provider throws on unsupported symbols instead of answering undefined. This broke SL/TP execution, manual closes, **and breach liquidation** for JPY-cross positions — a real (if narrow) instance of "account can't breach". Found crash-looping in production on a 0.01-lot GBPJPY position; the prior test suite missed it because tests mocked the probe as returning undefined while the real provider throws. Fixed at both layers + throw-mirroring regression tests.

### Problem 3 — "Users are able to scalp" → **CONFIRMED, severe**

Production holding-duration distribution (4,243 closed positions):

| Metric | Value |
|---|---|
| Held < 30s | 963 (22.7%) |
| Held < 60s | 1,779 (41.9%) |
| Held < 120s | **2,607 (61.4%)** |
| Median hold | **77 seconds** |
| Profit from <120s holds | **$83,451 of $109,099 total (76.5%)** |
| Manual closes among <120s | 2,471 of 2,607 (94.8%) |

Concentrated in XAUUSD. The platform currently has **no minimum-holding rule, no scalping detection, and no short-hold analytics**. In a simulated venue with instant fills, zero slippage, and fixed synthetic spreads, rapid in-and-out trading is structurally advantaged versus any real market — this is the primary economics leak and the top product-rule gap.

### Problem 4 — "Market data is delayed" → **PARTIALLY CONFIRMED; needs telemetry before deeper conclusions**

- Architecture is already streaming end-to-end: Twelve Data WebSocket (fx/metals) + Binance (crypto) → in-process quote cache → per-tick socket broadcast to clients (`io.local.emit('quote:tick')`, no throttle, no DB in the tick path, no client polling).
- Live sampling (6 samples/30s): tick ages 64ms–2.6s — arrival freshness is fine.
- **However:** XAUUSD's bid was byte-identical across 30 seconds while ticks kept arriving — the provider is re-sending unchanged prices. Whether Twelve Data's gold stream granularity is coarse enough to lag real interbank pricing (and hand scalpers a latency edge) cannot be concluded without per-stage latency telemetry and a reference-feed comparison — Phase 5 work. Note the tick `timestamp` is arrival-stamped (documented workaround for TD's minute-aligned forex timestamps), so provider-side delay is currently **unmeasurable** — that must change.

---

## 2. Requirement map: master-prompt asks vs. current reality

| Requirement | Status | Evidence / gap |
|---|---|---|
| Server-authoritative rules, P&L, equity, breach | ✅ Exists | All enforcement in backend services; frontend is display-only |
| Account state machine | ✅ Mostly | `active/breached/suspended/frozen/passed/closed` + phases; no auto-unbreach path; admin-only restore with audit log. No separate WARNING/RESTRICTED states (P3 enhancement) |
| Breach transactionality (persist, reason, timestamp, force-close, notify, audit) | ✅ Exists | `breachAccount()` does all of these; races CAS-guarded (fixed in prior sessions) |
| Pre-trade checks (state, lot, margin, positions, news, sessions) | ✅ Exists | `placeOrderCore`: tradability, lot step/max, max positions, news buffer, margin w/ aggregate exposure, mutex-serialized |
| Post-trade / tick-time monitoring incl. floating loss | ✅ Exists | positionMonitor → `evaluateAccount` per tick; equity-based daily/total loss |
| Daily loss vs `StartOfDayBalance − CurrentEquity`, snapshot + tz-fixed rollover | ✅ Exists | `dayStartEquity` baseline, daily rollover job (race-fixed 2026-08-11), EquitySnapshot persistence |
| Static drawdown | ✅ Exists | `checkTotalLoss(equity, initialBalance, %)` |
| Trailing drawdown (persisted HWM) | ⚠️ Partial | `highestEquity` is tracked/persisted but no trailing-drawdown rule consumes it — P2 (Phase 4) |
| Instrument spec table (contract size, pip, precision, lot bounds, leverage, spread, session) | ✅ Exists | [symbols.ts](backend/src/modules/market-data/symbols.ts) server-side; never trusted from client |
| **Minimum holding time (120s), all exit paths, partial-close aware** | ❌ Missing | **Top product gap — Phase 3.** Must ship with published-rule copy on site |
| **Scalping detection engine / risk score** | ❌ Missing | Phase 3; data above shows exactly what it will catch |
| Close-reason taxonomy (manual/SL/TP/liquidation/admin) | ✅ Exists | `closeReason` on positions already distinguishes these |
| Max lot per account | ✅ Exists | `ruleSet.maxLotSize` |
| Symbol-level max lot + aggregate exposure caps (defeat 5×1-lot splitting) | ⚠️ Partial | Margin check caps aggregate implicitly; no explicit per-symbol/aggregate lot caps — Phase 4 |
| Effective leverage / notional exposure monitoring | ⚠️ Partial | Margin-based only; no gross-notional/equity metric — Phase 4 |
| Rate limiting, idempotency, replay protection | ✅ Exists | tradingRateLimiter, clientOrderId, HMAC webhooks, device fingerprints |
| Rule-set versioning frozen per account | ✅ Exists | Full `ruleSet` snapshot embedded on each account at provision; later plan edits don't touch old accounts |
| Admin rule builder | ⚠️ Partial | Provision form supports per-account rule overrides; no standalone product builder UI — P3 |
| Append-only financial ledger | ⚠️ Partial | Trades + payments + audit logs reconstruct balance; no unified ledger collection — P2 (Phase 6 reconciliation makes this concrete) |
| Reconciliation worker | ❌ Missing | Phase 6 |
| Market-data latency telemetry (per-stage timestamps, percentiles, health panel) | ❌ Missing | Phase 5; `/api/market-data/status` exists (staleness per symbol) but no latency stages/percentiles |
| Stale-price protection (per-asset-class age caps, no execution on stale) | ✅ Exists | `getFreshQuote` + per-class MAX_QUOTE_AGE; execution/settlement refuse stale quotes; provider failover chain with health checks |
| Sequence/duplicate tick protection | ⚠️ Partial | Sanity filter (`isSaneQuote`) exists; no monotonic sequence tracking — P3 |
| WebSocket streaming to terminal | ✅ Exists | Socket-pushed `quote:tick`, no polling |
| Payout qualification with specific reason codes | ✅ Exists | payout.rules + eligibility endpoint (reserve, profit, funded status, interval) |
| Fraud/abuse monitoring | ⚠️ Partial | FraudEngine (login/trade sweeps, device/IP signals, auto-suspend + admin review); no multi-account trade-correlation or copy-trade detection — P3 |
| Economics dashboard / simulator / Monte Carlo | ❌ Missing | Phase 6; admin has revenue/analytics pages but no payout-liability, pass-rate cohorts, or simulator |
| Immutable audit logging | ✅ Exists | AuditService on every sensitive mutation (verified against production this week) |
| Race-condition safety (double close, breach-vs-order, restart) | ✅ Exists | CAS everywhere on money paths; extensive races fixed + regression-tested in prior sessions; 327 backend tests green |

## 3. Defect register

| ID | Sev | Defect | Location | Status |
|---|---|---|---|---|
| R-1 | **P0** | JPY-cross closes crash on `JPYUSD` probe → SL/TP, manual close, breach liquidation broken for GBPJPY/EURJPY | hybridProvider.getQuote / quoteConversion | **Fixed** `d53d6ec`, deploying |
| R-2 | **P1** | No minimum-holding rule; 76% of trader profit from sub-2-min scalps | product rules / execution | Phase 3 (next) |
| R-3 | **P1** | No provider-side latency measurement (arrival-stamped ticks make provider delay invisible); XAU stream granularity unverified | market-data pipeline | Phase 5 |
| R-4 | P2 | No explicit symbol-level / aggregate lot-exposure caps (margin is the only aggregate limiter) | placeOrderCore | Phase 4 |
| R-5 | P2 | Trailing drawdown not available as a rule type despite HWM being tracked | rule engine | Phase 4 |
| R-6 | P2 | No periodic reconciliation worker (balance-vs-trades, equity-vs-quotes) | jobs | Phase 6 |
| R-7 | P2 | No unified append-only ledger collection (reconstructable, but not first-class) | models | Phase 6 |
| R-8 | P3 | No scalping/rapid-profit analytics scores for admin review | fraud engine | Phase 3/6 |
| R-9 | P3 | No tick sequence numbers; no WARNING/RESTRICTED account states; no product-builder UI | various | Backlog |

## 4. Phased plan (agreed scope, in order)

1. ~~**Phase 1** — this audit~~ ✅
2. **Phase 2** — P0s: R-1 fixed & deployed; verify stuck GBPJPY position liquidates post-deploy. No other P0s found.
3. **Phase 3** — `minimumHoldingSeconds` (default 120) as a versioned rule-set field for **new** accounts (existing accounts keep their snapshot — no retroactive rule change), centralized `PositionExitPolicy` on every exit path (manual/partial/bulk/API) with SL/TP/liquidation/margin/breach exemptions, `earliest_close_at` in error payloads, scalping analytics, and published-rule copy (challenges page, FAQ, terms).
4. **Phase 4** — symbol-level max-lot map + aggregate exposure caps + effective-leverage monitor + trailing-drawdown rule type.
5. **Phase 5** — per-stage tick timestamps, latency percentiles, ticks/sec + stale panel in admin, provider-delay measurement.
6. **Phase 6** — economics dashboard (payout liability, pass rates, cohort margins), challenge simulator, reconciliation worker + ledger.

**Guiding principle honored throughout:** difficult to exploit, not difficult to trade — every enforcement is a published rule, evaluated server-side, with no hidden execution manipulation.
