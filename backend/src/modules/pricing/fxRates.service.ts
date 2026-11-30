import { logger } from '../../config/logger';

export const FX_BASE_CURRENCY = 'USD';
export const FX_SUPPORTED_CURRENCIES = ['EUR', 'GBP', 'CHF', 'INR', 'AUD', 'CAD'] as const;

export interface FxRates {
  base: typeof FX_BASE_CURRENCY;
  date: string;
  rates: Record<string, number>;
  fetchedAt: number;
}

interface FrankfurterResponse {
  amount: number;
  base: string;
  date: string;
  rates: Record<string, number>;
}

// Frankfurter republishes the ECB's daily reference rates - free, no API
// key, no rate limit that a pricing-page widget could realistically hit.
// ECB publishes once per business day (~16:00 CET), so this is genuinely
// live/current, not a hardcoded conversion, but it's not a tick-by-tick feed -
// the frontend labels it "updated <date>" rather than implying sub-minute
// movement.
const FRANKFURTER_URL = `https://api.frankfurter.app/latest?from=${FX_BASE_CURRENCY}&to=${FX_SUPPORTED_CURRENCIES.join(',')}`;

const CACHE_TTL_MS = 10 * 60 * 1000;

let cache: FxRates | null = null;
let inFlight: Promise<FxRates> | null = null;

async function fetchFromUpstream(): Promise<FxRates> {
  const res = await fetch(FRANKFURTER_URL);
  if (!res.ok) throw new Error(`Frankfurter FX request failed: ${res.status}`);
  const data = (await res.json()) as FrankfurterResponse;

  return {
    base: FX_BASE_CURRENCY,
    date: data.date,
    rates: { ...data.rates, [FX_BASE_CURRENCY]: 1 },
    fetchedAt: Date.now(),
  };
}

/** Shared by the /api/pricing/fx-rates route - cached so concurrent page loads never fan out into duplicate upstream calls, and stale-served on a transient upstream failure rather than breaking the currency converter. */
export async function getFxRates(): Promise<FxRates> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache;
  if (inFlight) return inFlight;

  inFlight = fetchFromUpstream()
    .then((fresh) => {
      cache = fresh;
      return fresh;
    })
    .catch((err) => {
      logger.warn({ err }, 'Live FX rate fetch failed, serving stale/cached rates for the currency converter');
      if (cache) return cache;
      throw err;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}
