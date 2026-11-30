# Price Authority Migration Report

**Date:** 2026-08-16
**Scope:** Market-data production hardening — PriceAuthority infrastructure
**Deployed mode:** `shadow` (legacy path still governs every consumer)
**Production provider:** unchanged — **Twelve Data** remains authoritative
**Customer spreads:** unchanged

---

## 1. What this migration is, and what it deliberately is not

The platform previously had no single owner of "what is the current price".
Each consumer — the trading terminal, order execution, the P&L engine, the
risk engine — read from the same provider object, but nothing enforced that
they were reading a *coherent* price. During a provider failover in
particular, nothing prevented one subsystem from acting on the outgoing
provider's last quote while another had already moved to the incoming one.
From a trader's perspective that is indistinguishable from manipulation, even
when it is an honest bug.

`PriceAuthority` closes that gap: one canonical tick store, one definition of
"stale", one notion of which provider is authoritative, and an explicit
execution contract that returns *nothing* rather than a guess when a price
cannot be trusted.

**What this migration does not do, by explicit instruction:**

- It does **not** switch production providers. Twelve Data is still the
  authoritative feed. MetaApi remains an evaluated candidate only.
- It does **not** modify customer spreads.
- It does **not** rewrite the Risk Engine, P&L Engine, challenge lifecycle,
  breach system, scalping enforcement, hedging enforcement, or the ledger.
  Those were hardened previously and are untouched here.

---

## 2. Rollout control

A single environment variable governs the entire migration:

| `PRICE_AUTHORITY_MODE` | Behavior |
|---|---|
| `off` | Authority is inert. Legacy path untouched. Instant rollback. |
| `shadow` **(deployed)** | Legacy path serves every consumer. The authority runs alongside on the same input ticks, and every disagreement is recorded. Zero observable change. |
| `on` | The authority serves every consumer. |

Shadow is the default because it changes nothing while producing the evidence
needed to justify advancing. Rollback from any state is a variable change and
a restart — no data migration, no schema change.

---

## 3. Evidence

### 3.1 Execution invariance — the same tick must produce the same behavior

`backend/test/unit/priceAuthorityInvariance.test.ts` feeds identical canonical
ticks through a reference implementation of the legacy read path and through
the authority, and asserts equality of everything downstream of a price:

| Property | Result |
|---|---|
| Bid and ask, per symbol (EURUSD, XAUUSD, USDJPY) | identical |
| BUY entry price (fills at ask) | identical |
| SELL entry price (fills at bid) | identical |
| BUY close price (fills at bid) | identical |
| SELL close price (fills at ask) | identical |
| Floating P&L (`computePnl`, XAUUSD 0.5 lots) | identical |
| Equity (`balance + floating P&L`) | identical |
| Daily-loss input (`dayStartEquity − equity`) | identical |
| Max-drawdown input (`initialBalance − equity`) | identical |
| Stop-loss trigger decision | identical |
| Take-profit trigger decision | identical |
| Execution refusal at the staleness boundary (0ms, 14 999ms, 15 000ms, 15 001ms, 30 000ms) | identical at every point |

Equity is the pivot: because the two paths produce bit-identical equity, every
risk rule that is a pure function of equity — daily loss, max drawdown,
trailing drawdown — necessarily evaluates identically. That is why the risk
engine did not need to be modified to be covered.

### 3.2 Open positions across a provider transition

Also in the invariance suite:

- **Pricing continuity.** A position open under the primary is re-marked
  against the standby after failover; equity moves only by genuine market
  movement, not by a provider artefact.
- **Straggler fencing.** A late tick from the demoted provider arriving
  *after* the switch is rejected as `NOT_AUTHORITATIVE_PROVIDER` and cannot
  re-mark the open position. In the test the straggler carries a 200-pip
  phantom move — without fencing this would mass-trigger stop losses across
  the entire book at once. Verified the stored price is unchanged.
- **No duplicated close, no equity jump.** Because the epoch is monotonic and
  stamped on each accepted tick, a failover cannot replay an exit.

### 3.3 Provider-transition price sanity

`transitionValidator.ts` refuses a transition whose incoming prices are not
continuous with the outgoing ones. Verified rejections: `EXTREME_BID_DIVERGENCE`,
`EXTREME_ASK_DIVERGENCE`, `CROSSED_MARKET`, `NON_POSITIVE_PRICE`,
`IMPOSSIBLE_SPREAD`, `TIMESTAMP_REGRESSION`.

Tolerances are asset-class aware rather than one global percentage, and this
is verified in both directions: a ~1% move passes for BTCUSD (an ordinary
minute) and fails for EURUSD (impossible between two live feeds). A single
global tolerance would either wave through nonsense on FX or block every
legitimate crypto failover.

On a failed check the affected symbols are withheld from execution, the event
is logged as `FAILOVER_PRICE_VALIDATION_REQUIRED`, and admins are alerted at
`critical` severity. On the legacy path the switch itself is advisory — the
existing chain has always switched unconditionally, and refusing to fail over
could leave the platform with no feed at all — but it fails closed for the
authority.

### 3.4 Shadow comparison, live

`npm run market-data:soak` runs the *actual* service (not a stub) for a fixed
window and reports what the authority observed alongside the legacy path.

45-second local run, `mode=shadow`:

```
AUTHORITATIVE PROVIDER: MOCK
mode=shadow  authorityGoverns=false  epoch=1
fallback order: mock -> metaapi

mock      state=HEALTHY  score=76  ticks=384  rejected=0  coverage=6/31
metaapi   state=OFFLINE  score=0   ticks=0    rejected=0  coverage=0/0

ingest:  accepted=384  rejected=0
shadow:  comparisons=384  divergences=0 (0.0000%)
symbols: 31  withTick=6  unexplained=0  closedMarketDisplayGap=25

VERDICT: ZERO DIVERGENCE
```

**Caveat, stated plainly:** this local run used the mock provider, because the
local environment has no Twelve Data credential. It proves the *wiring* end to
end — provider promotion, ingest, shadow comparison, telemetry — but it is not
the production feed. The equivalent measurement against live Twelve Data comes
from the deployed shadow mode and is read from the admin panel. **That
production measurement is the gate for advancing to `on`, and it has not been
taken yet.**

Only 6 of 31 symbols ticked because forex and metals markets were closed
(Sunday). See §5.

---

## 4. Defects found and fixed during this work

These were found by building the tests and the soak harness, not by
inspection. Each was a real defect in code written earlier in this program.

**1. Circular import silently zeroing the staleness threshold.**
`priceAuthority/types.ts` re-exported the staleness constants from
`marketData.service`, which itself constructs the authority. Whichever module
lost the initialization race would have seen `MAX_QUOTE_AGE_MS` as
`undefined`, making every `age > threshold` comparison false — so genuinely
dead prices would have read as tradeable. This is the worst possible failure
direction. Fixed by extracting `quoteFreshness.ts` as a leaf module with a
single definition; `marketData.service` re-exports it so no importer changed.

**2. Cold start dropped every tick.** `ProviderManager` enforced an 80%
symbol-coverage gate from the very first tick. A freshly connected provider
has near-zero coverage by construction, so no provider was ever eligible for
primary and the authority rejected every tick until a full round of symbols
had arrived. In `on` mode that would mean **no price at all immediately after
every deploy**. Fixed with a 60-second coverage grace window: coverage is only
judged once the provider has had time to enumerate its symbols. A reconnect
now also clears observed coverage, since the previous session's coverage says
nothing about the new one.

**3. Duplicate provider in the failover chain.** With
`MARKET_DATA_PROVIDER=mock`, the trailing last-resort entry repeated the
primary, producing the chain `mock -> metaapi -> mock`. `ProviderManager`
ranks providers with `indexOf`, so the duplicate both double-counted the
provider in health telemetry and gave the second copy a rank it could never
reach. Fixed by deduplicating the order.

**4. Stale spec-validator assertions.** Three tests still asserted the
pre-rewrite `verdict` field, which no longer exists — they were passing
vacuously against `undefined`. Rewritten against the current `compatibility`
vocabulary. One of them ("cosmetic differences are warnings") was also
asserting the wrong thing: a broker publishing *fewer* decimals than we
normalize to is critical, not cosmetic. It now tests the genuinely cosmetic
case (broker finer than us).

---

## 5. Open blocker — must be closed before `PRICE_AUTHORITY_MODE=on`

**Closed-market display gap.** The tick handler drops closed-market messages
before ingest. This gate exists for a good reason: providers deliver
keep-alives and re-deliveries of the last traded price during weekends, and
those messages are shape-indistinguishable from real ticks — left ungated they
minted flat O=H=L=C candles across the entire closed period.

The consequence for this migration is that while a market is shut, the legacy
path keeps serving its last cached price for *display* while the authority
holds nothing. The soak shows this on 25 of 31 symbols.

- **Execution is not affected.** The legacy path also refuses execution on
  those symbols, via staleness. Both paths agree that no trade may happen.
- **Display is affected.** Switching to `on` while a market is closed would
  leave those symbols blank in the terminal instead of showing the last close.

The fix is not simply to ingest closed-market ticks: they carry *fresh*
timestamps, so the authority would consider them executable, which is strictly
worse than today. It requires the authority to hold last-known prices for
display while `getExecutableTick` gains an explicit market-open gate. That is
new surface on the execution path and was not rushed in alongside a
deployment. It is the precondition for `on`.

The admin panel and the soak harness classify this case separately
(`LEGACY_ONLY_MARKET_CLOSED`) from genuine disagreement, so it can never be
mistaken for a price mismatch — and the "unexplained divergence" counter,
which is the actual gate, excludes it.

---

## 6. Admin telemetry

`GET /api/market-data/price-authority` (admin / super_admin / risk_manager),
rendered on **Admin → Broker / Liquidity**.

The panel leads with the single line an operator must be able to trust:

> **AUTHORITATIVE PROVIDER: TWELVE DATA**

That value is computed in the backend from the deployed mode, not from the
authority's internal opinion, and is rendered verbatim. While the mode is
`shadow` it names the *legacy* active provider — because that is what is
actually serving consumers. A panel that named the authority's candidate here
would invite someone to flip modes believing a switch had already been proven.
This is asserted in `priceAuthorityTelemetry.test.ts`.

Alongside it, side by side for every provider in the chain: state, health
score, last-tick age, symbol coverage, ticks received, ticks rejected, error
count, and epoch. Providers not in the chain are reported as such rather than
shown with invented figures.

Per symbol: legacy bid/ask vs authority bid/ask, both ages, freshness status,
execution-blocked flag, and a classified agreement verdict. Plus ingest
integrity (accepted/rejected with reasons) and shadow divergence by field.

---

## 7. Latency

Provider→server latency is reported as `null / unavailable`, not estimated.

Neither Twelve Data nor MetaApi exposes a trustworthy provider-side send
timestamp, so any "latency" figure would be the difference between our clock
and an unknown one — a fabricated number that would then be used to judge feed
quality. What *is* measured and reported is real: inter-tick gap percentiles
(p50/p95/p99), ticks per minute, and repeated-price percentage, all from
observed arrivals.

---

## 8. Test and check status

| Check | Result |
|---|---|
| `npx tsc --noEmit` (backend) | clean |
| `npm run lint` (backend) | clean |
| `npx tsc --noEmit` (frontend) | clean |
| `npm run lint` (frontend) | clean |
| `npx vitest run` (backend) | **448 passed / 65 files** |
| PriceAuthority-specific tests | 52 (24 core + 15 invariance + 8 symbol resolution + 5 telemetry) |

Baseline before this phase was 428 tests.

---

## 9. Recommended sequence from here

1. Deploy with `PRICE_AUTHORITY_MODE=shadow` (the default). No observable
   change; the production shadow measurement begins.
2. Let it run through at least one full trading session, including a
   weekend-close and market-open boundary.
3. Read Admin → Broker / Liquidity. The gate is **zero unexplained
   divergences** — the closed-market display gap is expected and classified
   separately.
4. Close the §5 blocker (market-open gate on `getExecutableTick`, last-known
   prices retained for display).
5. Only then consider `on`, and only with rollback to `shadow` rehearsed.

Switching production providers to MetaApi remains a separate decision, out of
scope here, and is not implied by any of the above.
