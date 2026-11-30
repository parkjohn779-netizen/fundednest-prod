# MARKET_DATA_BENCHMARK_REPORT.md

**Window:** 2026-08-17T06:34:41.414Z → 2026-08-17T06:42:03.777Z (300s)
**Symbols:** 31 · **Providers:** metaapi

**Production baseline (2026-08-13, live FX/metals):** median gap ~2000ms · p95 ~4000ms · repeated prices ~42%

## Provider summary

| Provider | Coverage | Ticks | Gap p50 | Gap p95 | Gap p99 | Repeated % |
|---|---|---|---|---|---|---|
| metaapi | 30/31 | 740 | 3143ms | 6290ms | 9962ms | 28.2% |

## metaapi — per symbol

**Silent (no ticks):** XRPUSD

| Symbol | Ticks | Unique | Rep % | p50 | p95 | p99 | Spread p50 | Spread p95 | Spread min–max |
|---|---|---|---|---|---|---|---|---|---|
| EURUSD | 32 | 21 | 35.5 | 3527 | 6292 | 11540 | 0 | 0.00008 | 0–0.00008 |
| GBPUSD | 38 | 26 | 32.4 | 2776 | 5768 | 5774 | 0 | 0.00012 | 0–0.00012 |
| USDJPY | 36 | 30 | 17.1 | 3144 | 5245 | 5765 | 0 | 0.008 | 0–0.008 |
| USDCHF | 32 | 24 | 25.8 | 3293 | 6131 | 6949 | 0.00011 | 0.00012 | 0.00011–0.00012 |
| AUDUSD | 26 | 21 | 20 | 2994 | 7343 | 13104 | 0 | 0.0001 | 0–0.0001 |
| USDCAD | 25 | 15 | 41.7 | 4710 | 7490 | 8915 | 0.00012 | 0.00015 | 0.00012–0.00015 |
| NZDUSD | 28 | 22 | 22.2 | 3370 | 6288 | 6436 | 0.00012 | 0.00013 | 0.00012–0.00013 |
| EURJPY | 34 | 26 | 24.2 | 2932 | 4725 | 5090 | 0.01 | 0.014 | 0.01–0.014 |
| EURGBP | 24 | 18 | 26.1 | 3436 | 8030 | 8396 | 0 | 0.00011 | 0–0.00011 |
| EURCHF | 26 | 16 | 40 | 3147 | 6293 | 7336 | 0.00009 | 0.00011 | 0.00009–0.00012 |
| EURAUD | 32 | 26 | 19.4 | 2770 | 4197 | 4347 | 0.00008 | 0.00016 | 0.00008–0.00016 |
| EURCAD | 27 | 17 | 38.5 | 3436 | 5089 | 7347 | 0.00008 | 0.00019 | 0.00008–0.00019 |
| EURNZD | 18 | 16 | 11.8 | 4043 | 13111 | 13111 | 0.00014 | 0.00038 | 0.00014–0.00038 |
| GBPJPY | 31 | 27 | 13.3 | 2623 | 5240 | 5467 | 0 | 0.012 | 0–0.012 |
| GBPCHF | 27 | 14 | 50 | 3148 | 5088 | 6812 | 0.00011 | 0.00018 | 0.00011–0.00018 |
| GBPAUD | 28 | 23 | 18.5 | 3146 | 4323 | 4692 | 0.00017 | 0.00034 | 0.00017–0.00034 |
| GBPCAD | 25 | 18 | 29.2 | 2912 | 6290 | 6290 | 0.00017 | 0.00033 | 0.00017–0.00033 |
| AUDJPY | 26 | 17 | 36 | 2834 | 5073 | 6143 | 0.008 | 0.01 | 0.008–0.01 |
| AUDNZD | 24 | 15 | 39.1 | 2933 | 5767 | 6122 | 0.00011 | 0.00017 | 0.00011–0.00017 |
| AUDCAD | 21 | 15 | 30 | 3529 | 9488 | 9488 | 0.0001 | 0.0002 | 0.0001–0.0002 |
| CADJPY | 21 | 12 | 45 | 3528 | 5771 | 5771 | 0.008 | 0.018 | 0.008–0.018 |
| CHFJPY | 18 | 14 | 23.5 | 3156 | 9962 | 9962 | 0.008 | 0.024 | 0.008–0.024 |
| NZDJPY | 23 | 16 | 31.8 | 3146 | 5618 | 6294 | 0.011 | 0.017 | 0.011–0.017 |
| XAUUSD | 26 | 23 | 12 | 2620 | 5089 | 5241 | 0 | 0.57 | 0–0.57 |
| XAGUSD | 25 | 20 | 20.8 | 2627 | 4710 | 4715 | 0.015 | 0.031 | 0.015–0.041 |
| BTCUSD | 20 | 17 | 15.8 | 3148 | 7345 | 7345 | 0 | 43 | 0–43 |
| ETHUSD | 11 | 8 | 30 | 3669 | 14974 | 14974 | 0 | 3 | 0–3 |
| XRPUSD | 0 | 0 | — | — | — | — | — | — | —–— |
| SOLUSD | 14 | 6 | 61.5 | 3670 | 9959 | 9959 | 0.43 | 0.86 | 0–0.86 |
| LTCUSD | 5 | 3 | 50 | 4040 | 45756 | 45756 | 0.62 | 0.62 | 0–0.62 |
| ADAUSD | 17 | 5 | 75 | 2695 | 9289 | 9289 | 0 | 0.0062 | 0–0.0062 |

Integrity — out-of-order: 0 · duplicates: 29 · crossed books: 0 · disconnects: 0

Provider→server latency: **not measurable** — neither provider publishes a trustworthy per-tick origin timestamp, so this is reported as null rather than estimated from arrival time.

## Interpretation notes

- A run taken while the FX market is closed is not evidence about cadence: quiet books legitimately produce large gaps and near-100% repeated prices. Only live-session runs count.
- Spread figures here are observed distributions from the source feed. They are NOT a recommendation to change customer-facing trading conditions, which is a separate decision requiring the account/commission model to be understood.
- "Leads price discovery" is a RELATIVE measure between two feeds sampled by one process over one window. It is not provider→server latency, which stays unmeasurable and is reported as null rather than estimated.