# Market Data Benchmark Report

**Date:** 2026-08-17
**Windows:** MetaApi 06:34:41–06:42:03 UTC (300s, live Monday session) · Twelve Data from production telemetry over the same live session
**Question:** should FundedNest promote MetaApi over Twelve Data as the authoritative FX/metals feed?

## Recommendation

```
KEEP_TWELVE_DATA
```

Not a close call, and the opposite of the working assumption going in. MetaApi
is slower on every cadence measure **and** its feed is not currently fit to
price customer orders.

---

## 1. Cadence — Twelve Data wins by 4–5×

Per-symbol, major pairs, both during the live Monday session:

| Measure | Twelve Data (production) | MetaApi (live sample) | Winner |
|---|---|---|---|
| Ticks/min per symbol | **28–34** | 5–8 | Twelve Data |
| Inter-tick gap p50 | **~2.0 s** | 3.14 s | Twelve Data |
| Inter-tick gap p95 | **~4.0 s** | 6.29 s | Twelve Data |
| Worst observed gap | ~4 s | 13.1 s (AUDUSD) | Twelve Data |
| Symbols silent | 0/31 | 1/31 (XRPUSD) | Twelve Data |
| Disconnects | 0 | 0 | tie |

MetaApi delivered **740 ticks across all 31 symbols in 5 minutes**. Twelve Data
delivers roughly that many for a *single* symbol in the same window.

Metals and crypto are worse still on MetaApi: XAUUSD 5.2 ticks/min, BTCUSD 4.0,
ETHUSD 2.2, LTCUSD 1.0. Production Binance crypto runs at 2,411 ticks/min for
BTCUSD — three orders of magnitude more.

## 2. The disqualifying finding — zero spreads

More than half of MetaApi's ticks on the major pairs carried **bid exactly
equal to ask**:

| Symbol | spread min | spread p50 | spread p95 | spread max |
|---|---|---|---|---|
| EURUSD | 0 | **0** | 0.00008 | 0.00008 |
| GBPUSD | 0 | **0** | 0.00012 | 0.00012 |
| USDJPY | 0 | **0** | 0.008 | 0.008 |
| AUDUSD | 0 | **0** | 0.0001 | 0.0001 |
| XAUUSD | 0 | **0** | — | 0.57 |
| BTCUSD | 0 | **0** | — | 43 |

A zero spread is not a market. It means a round trip costs nothing, so a trader
could open and instantly close a position for free, repeatedly, without limit —
risk-free optionality handed out on every tick.

This is not a measurement artefact. The adapter passes MetaApi's `bid` and
`ask` through untouched (`metaApiProvider.ts`), so the feed itself emitted
those values. The distribution is bimodal — either exactly 0 or exactly one
spread step — which is consistent with the bridge emitting an update when only
one side moved and carrying an equal value on the other.

**`isSaneQuote` permits `bid <= ask`.** Had MetaApi been promoted on the
strength of the earlier closed-market observation, those quotes would have
reached the execution engine intact.

Fixed in this change: the PriceAuthority validator now rejects `bid == ask`
for forex and metals as `ZERO_SPREAD` (crypto exempt — genuinely zero-spread
books do occur on some venues). The authority is in shadow mode, so this
changes nothing in production today and closes the hole for any future
promotion.

## 3. The earlier XAUUSD spread finding is now retired

The closed-market observation of **XAUUSD 1.97 (MetaApi) vs 0.25 (synthesized)**
was carried as `CLOSED-MARKET OBSERVATION, NOT PRODUCTION EVIDENCE`. Live data
now supersedes it: MetaApi's live XAUUSD spread ranged 0 to 0.57 with a median
of 0. The 1.97 figure was a weekend artefact and should not be used to argue
anything about spread competitiveness.

This is exactly why that finding was held back from being treated as evidence.

## 4. Provider→server latency

```
UNAVAILABLE
```

Neither provider publishes a trustworthy per-tick origin timestamp, so this is
reported as null rather than estimated from arrival time. Unchanged.

What *is* measurable is relative arrival advantage between two feeds sampled by
one process over one window. That comparison was not run here because a
simultaneous both-provider sample was not possible: production has Twelve Data
but had no MetaApi credentials, and the local environment has MetaApi but no
Twelve Data key. The cadence figures above are nonetheless directly comparable,
because tick rate and inter-tick gap are properties of the feed rather than of
the network path.

## 5. What this does and does not settle

**Settled:** MetaApi as currently provisioned — an OANDA demo account via the
MetaApi bridge — must not become the authoritative feed. It is slower and it
emits untradeable quotes.

**Not settled:** whether a *live* MetaApi account on a different broker would
behave differently. Demo bridges are known to differ from live ones. If MetaApi
is to be reconsidered, it needs a live account and a fresh benchmark, and the
zero-spread behaviour must be explained before anything else is measured.

**Also not settled:** whether Twelve Data is good enough. See below — it wins
this comparison without being fast.

## 6. The real answer to "I want real-time live trading"

Twelve Data wins here, but it is not tick-by-tick. At a p50 gap of ~2s and p95
of ~4s, a trader clicking buy is acting on a price up to four seconds old, and
symbols routinely flip to `Delayed` in the admin panel because the forex
delayed threshold is 3s. That is the honest position: **the platform's FX feed
is currently the better of two slow feeds.**

Neither provider evaluated so far delivers genuine tick data. Options, in
rough order of cost:

1. **Twelve Data plan upgrade** — their WebSocket tier governs delivery rate.
   Cheapest test of whether the current cadence is a plan limit or a product
   limit.
2. **A real tick provider** for FX/metals.
3. **A live MetaApi/MT5 account with a real broker**, re-benchmarked, only
   after the zero-spread behaviour is explained.

Crypto is already genuinely real-time via Binance (8 ms p50) and needs nothing.

I have not made any of these changes. Provider promotion remains your decision,
and this report exists so it is made on numbers rather than assumption.

## 7. Method

- `npm run market-data:benchmark -- --duration=300 --providers=metaapi`
- Twelve Data figures read from live production telemetry (Admin → Broker /
  Liquidity) over the same session.
- Measurements taken against the platform's own gates (`isSaneQuote`,
  `maxQuoteAgeMsFor`) so the counts describe what the platform would actually
  have done with each feed.
- Production remained on `PRICE_AUTHORITY_MODE=shadow` with Twelve Data
  authoritative throughout. No customer pricing was affected by this exercise.
