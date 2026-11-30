import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { NewsCalendarProvider, NewsEvent } from './types';

/** Finnhub's economic-calendar `country` field -> the currency code(s) it moves. */
const COUNTRY_TO_CURRENCIES: Record<string, string[]> = {
  US: ['USD'],
  EU: ['EUR'],
  GB: ['GBP'],
  JP: ['JPY'],
  CH: ['CHF'],
  AU: ['AUD'],
  CA: ['CAD'],
  NZ: ['NZD'],
};

function toDateOnly(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

interface FinnhubEconomicEvent {
  event?: string;
  impact?: string;
  time?: string; // "YYYY-MM-DD HH:mm:ss"
  country?: string;
}

interface FinnhubCalendarResponse {
  economicCalendar?: FinnhubEconomicEvent[];
}

function normalizeImpact(raw: string | undefined): 'low' | 'medium' | 'high' | null {
  const v = raw?.toLowerCase();
  if (v === 'high' || v === 'medium' || v === 'low') return v;
  return null;
}

/**
 * Real economic-calendar backed news restriction, via Finnhub's free
 * `/calendar/economic` endpoint. An event is relevant to a symbol if the
 * event's country currency appears in that symbol (e.g. a US event is
 * relevant to EURUSD, USDJPY, and gold - XAUUSD trades against USD).
 */
export class FinnhubNewsCalendarProvider implements NewsCalendarProvider {
  async getUpcomingEvents(symbol: string, fromMs: number, toMs: number): Promise<NewsEvent[]> {
    try {
      const url = `https://finnhub.io/api/v1/calendar/economic?from=${toDateOnly(fromMs)}&to=${toDateOnly(toMs)}&token=${env.FINNHUB_API_KEY}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Finnhub economic calendar request failed: ${res.status}`);
      const data = (await res.json()) as FinnhubCalendarResponse;

      const relevantCurrencies = new Set(
        Object.values(COUNTRY_TO_CURRENCIES)
          .flat()
          .filter((ccy) => symbol.includes(ccy)),
      );
      // Gold trades against USD even though "XAU" itself isn't a country currency code.
      if (symbol.startsWith('XAU') || symbol.startsWith('XAG')) relevantCurrencies.add('USD');

      return (data.economicCalendar ?? [])
        .map((e): NewsEvent | null => {
          const impact = normalizeImpact(e.impact);
          if (!impact || !e.time || !e.country) return null;
          const currencies = COUNTRY_TO_CURRENCIES[e.country] ?? [];
          if (!currencies.some((c) => relevantCurrencies.has(c))) return null;

          const timestamp = new Date(e.time.replace(' ', 'T') + 'Z').getTime();
          if (!Number.isFinite(timestamp) || timestamp < fromMs || timestamp > toMs) return null;

          return { symbol, impact, timestamp };
        })
        .filter((e): e is NewsEvent => e !== null);
    } catch (err) {
      // Fail open (no restriction) rather than fail closed (block all
      // trading) if the calendar API is unreachable - a missed rule check
      // is safer for uptime than an outage in a third-party API silently
      // freezing every trader's ability to open a position.
      logger.error({ err, symbol }, 'Finnhub economic calendar lookup failed, treating as no restricting events');
      return [];
    }
  }
}

export class MockNewsCalendarProvider implements NewsCalendarProvider {
  // No external news calendar configured - returns no events so the
  // restriction never blocks trading until a calendar provider is set.
  async getUpcomingEvents(_symbol: string, _fromMs: number, _toMs: number): Promise<NewsEvent[]> {
    return [];
  }
}

/**
 * The country names FinanceFlowAPI's `/financial-calendar` endpoint expects
 * for the `country` query param, mapped to the currency each moves. "United
 * States" is confirmed from FinanceFlowAPI's own docs example; the other
 * three are unverified guesses at the exact string their API wants - each
 * country is fetched independently (see FinanceFlowNewsCalendarProvider) so
 * a wrong string for one country only silently drops that country's events
 * rather than breaking the others. Verify against a real key's response
 * from GET /api/v1/calendar-catalog and correct here if needed.
 */
const FINANCE_FLOW_COUNTRY_TO_CURRENCY: Record<string, string> = {
  'United States': 'USD',
  'Euro Area': 'EUR',
  'United Kingdom': 'GBP',
  Japan: 'JPY',
};

interface FinanceFlowEvent {
  country?: string;
  report_name?: string;
  economicImpact?: string;
  datetime?: string;
}

// Verified against a live 14-day/4-country sample: FinanceFlowAPI's actual
// economicImpact enum is Major/Moderate/Standard, not High/Medium/Low as
// their docs example implied - mapping "high"/"medium"/"low" here would have
// silently dropped every event (including "Major", the ones this rule most
// needs to catch), since none of those strings ever appear in real responses.
function financeFlowImpact(raw: string | undefined): 'low' | 'medium' | 'high' | null {
  switch (raw?.toLowerCase()) {
    case 'major':
      return 'high';
    case 'moderate':
      return 'medium';
    case 'standard':
      return 'low';
    default:
      return null;
  }
}

interface CachedCountryEvents {
  fetchedAt: number;
  events: NewsEvent[];
}

/**
 * Free-tier-friendly economic calendar via FinanceFlowAPI. Their free plan
 * is capped at 200 requests/month, far too low to call live on every trade
 * (execution.service.ts previously did exactly that against Finnhub). Instead
 * this caches each country's events in memory for CACHE_TTL_MS and refetches
 * lazily - at one fetch per country per day across the 4 majors above, that's
 * ~120 requests/month, comfortably under the free cap. Trades not touching
 * USD/EUR/GBP/JPY (or gold, USD-relevant) get no news-based restriction from
 * this provider - narrower coverage than paid tiers, acceptable trade-off for
 * $0/mo.
 */
export class FinanceFlowNewsCalendarProvider implements NewsCalendarProvider {
  private cache = new Map<string, CachedCountryEvents>();
  private static readonly CACHE_TTL_MS = 24 * 60 * 60 * 1000;
  // Fetch a window wider than the cache TTL so a request near the end of a
  // cached day still has tomorrow's events available without a refetch.
  private static readonly FETCH_WINDOW_DAYS = 3;

  private async getCountryEvents(country: string, currency: string): Promise<NewsEvent[]> {
    const cached = this.cache.get(country);
    if (cached && Date.now() - cached.fetchedAt < FinanceFlowNewsCalendarProvider.CACHE_TTL_MS) {
      return cached.events;
    }

    try {
      const dateFrom = toDateOnly(Date.now());
      const dateTo = toDateOnly(Date.now() + FinanceFlowNewsCalendarProvider.FETCH_WINDOW_DAYS * 86_400_000);
      const url =
        `https://financeflowapi.com/api/v1/financial-calendar?api_key=${env.FINANCE_FLOW_API_KEY}` +
        `&country=${encodeURIComponent(country)}&date_from=${dateFrom}&date_to=${dateTo}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`FinanceFlowAPI calendar request failed: ${res.status}`);
      const data = (await res.json()) as FinanceFlowEvent[];

      const events = (Array.isArray(data) ? data : [])
        .map((e): NewsEvent | null => {
          const impact = financeFlowImpact(e.economicImpact);
          const timestamp = e.datetime ? new Date(e.datetime).getTime() : NaN;
          if (!impact || !Number.isFinite(timestamp)) return null;
          // symbol is filled in per-call by the caller once we know which
          // requested symbol this currency is relevant to.
          return { symbol: currency, impact, timestamp };
        })
        .filter((e): e is NewsEvent => e !== null);

      this.cache.set(country, { fetchedAt: Date.now(), events });
      return events;
    } catch (err) {
      logger.warn({ err, country }, 'FinanceFlowAPI calendar lookup failed, using stale/empty cache for this country');
      // Keep serving a stale cache rather than dropping coverage entirely on
      // a transient failure; only truly empty on the very first fetch.
      return cached?.events ?? [];
    }
  }

  async getUpcomingEvents(symbol: string, fromMs: number, toMs: number): Promise<NewsEvent[]> {
    const relevantCountries = Object.entries(FINANCE_FLOW_COUNTRY_TO_CURRENCY).filter(
      ([, currency]) => symbol.includes(currency) || ((symbol.startsWith('XAU') || symbol.startsWith('XAG')) && currency === 'USD'),
    );

    const results = await Promise.all(relevantCountries.map(([country, currency]) => this.getCountryEvents(country, currency)));
    return results
      .flat()
      .filter((e) => e.timestamp >= fromMs && e.timestamp <= toMs)
      .map((e) => ({ ...e, symbol }));
  }
}

export function getNewsCalendarProvider(): NewsCalendarProvider {
  if (env.FINANCE_FLOW_API_KEY) return new FinanceFlowNewsCalendarProvider();
  if (env.FINNHUB_API_KEY) return new FinnhubNewsCalendarProvider();
  return new MockNewsCalendarProvider();
}
