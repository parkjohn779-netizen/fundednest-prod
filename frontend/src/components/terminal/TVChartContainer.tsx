"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import type { ChartPropertiesOverrides, IChartingLibraryWidget, ResolutionString } from "@/types/charting_library/charting_library";
import { createFundedNestDatafeed } from "./datafeed";
import { useAuthStore } from "@/store/authStore";
import { SOCKET_RECONNECTED_EVENT } from "@/lib/socket";

declare global {
  interface Window {
    TradingView?: {
      widget: new (options: Record<string, unknown>) => IChartingLibraryWidget;
    };
  }
}

/**
 * The chart library saves its own copy of these in localStorage and that
 * copy wins over the constructor, so a browser that once had the light theme
 * keeps a white chart. They are applied again once the chart is ready.
 */
const CHART_OVERRIDES: Partial<ChartPropertiesOverrides> = {
  "paneProperties.background": "#0b0f19",
  "paneProperties.backgroundType": "solid",
  "paneProperties.vertGridProperties.color": "#141c2b",
  "paneProperties.horzGridProperties.color": "#141c2b",
  // v33 draws grid lines dotted by default; keep them solid.
  "paneProperties.vertGridProperties.style": 0,
  "paneProperties.horzGridProperties.style": 0,
  "scalesProperties.textColor": "#8391a7",
  "mainSeriesProperties.candleStyle.upColor": "#22d3ee",
  "mainSeriesProperties.candleStyle.downColor": "#f87171",
  "mainSeriesProperties.candleStyle.borderUpColor": "#22d3ee",
  "mainSeriesProperties.candleStyle.borderDownColor": "#f87171",
  "mainSeriesProperties.candleStyle.wickUpColor": "#22d3ee",
  "mainSeriesProperties.candleStyle.wickDownColor": "#f87171",
};

export function TVChartContainer({ symbol }: { symbol: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<IChartingLibraryWidget | null>(null);
  const mountedSymbolRef = useRef<string | null>(null);
  const accessToken = useAuthStore((s) => s.accessToken);
  const accessTokenRef = useRef(accessToken);
  const [scriptLoaded, setScriptLoaded] = useState(false);

  useEffect(() => {
    accessTokenRef.current = accessToken;
  }, [accessToken]);

  // Mount the widget once the library script has loaded and we have a token
  // for the datafeed's socket subscription. Symbol changes after that reuse
  // setSymbol() instead of remounting the whole widget.
  //
  // Deps are `[scriptLoaded, hasToken]`, not `[scriptLoaded, accessToken]`:
  // a boolean only flips false->true once a session has a token at all,
  // whereas the raw token string changes on every rotation/refresh (every
  // 15-60 min). React tears down and reruns an effect on every dependency
  // change regardless of the internal guard below, so keeping the raw
  // token in this array meant a routine token refresh fully remounted the
  // widget - wiping the current viewport, zoom, and any drawings - purely
  // to get a fresh token into the datafeed's closure. The datafeed instead
  // reads the token through `getAccessToken()`, a stable closure over
  // `accessTokenRef`, so a rotation updates the ref in place with no
  // remount at all.
  const hasToken = Boolean(accessToken);
  useEffect(() => {
    if (!scriptLoaded || !hasToken || !containerRef.current || widgetRef.current) return;

    mountedSymbolRef.current = symbol;
    const widget = new window.TradingView!.widget({
      symbol,
      interval: "15" as ResolutionString,
      container: containerRef.current,
      datafeed: createFundedNestDatafeed(() => accessTokenRef.current ?? ""),
      library_path: "/charting_library/",
      locale: "en",
      theme: "dark",
      autosize: true,
      timezone: "Etc/UTC",
      toolbar_bg: "#0b0f19",
      loading_screen: { backgroundColor: "#0b0f19", foregroundColor: "#6366f1" },
      disabled_features: ["header_symbol_search", "header_compare"],
      enabled_features: ["hide_left_toolbar_by_default"],
      overrides: CHART_OVERRIDES,
    });

    widgetRef.current = widget;
    void widget.chartReady().then(() => widget.applyOverrides(CHART_OVERRIDES));

    return () => {
      widget.remove();
      widgetRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scriptLoaded, hasToken]);

  useEffect(() => {
    const widget = widgetRef.current;
    if (!widget) return;
    // Skip the call entirely when the widget was just constructed with this
    // exact symbol (true on every mount, since the constructor above already
    // sets it) - otherwise this ran a second, redundant resolveSymbol/
    // getBars/subscribe round-trip immediately after mount, on every single
    // page load.
    if (mountedSymbolRef.current === symbol) return;
    mountedSymbolRef.current = symbol;
    // onChartReady's callback is deprecated and, in the bundled library
    // version, does not reliably fire for calls made after the chart is
    // already ready (only the very first, at-mount call is guaranteed) -
    // every symbol switch after the initial mount silently no-op'd,
    // leaving the header/OHLC stuck on the first symbol while the datafeed
    // underneath had already correctly moved on (confirmed via network
    // panel: the getBars request for the new symbol did fire). chartReady()
    // is the documented replacement and a real Promise, not a callback
    // registry.
    void widget.chartReady().then(() => {
      widget.activeChart().setSymbol(symbol);
    });
    // KNOWN LIMITATION, investigated and left as-is: setSymbol() correctly
    // switches everything that actually matters for trading - resolveSymbol/
    // getBars fire for the new symbol (confirmed via network panel),
    // activeChart().symbol() reports it correctly, and setSymbol's own
    // returned promise resolves true. But the pane's overlaid legend (the
    // "SYMBOL · interval · O/H/L/C" text drawn on the chart itself, not the
    // header toolbar) visibly stays on the previous symbol and stops
    // updating even its price entirely - a stale binding inside the vendored
    // library's legend component that setSymbol doesn't re-wire. Tried and
    // ruled out: chartReady() vs the deprecated onChartReady (no
    // difference), resetCache()+resetData() (works for the reconnect case
    // below, not this), toggling paneProperties.legendProperties.showLegend
    // off/on, a window resize event, executeActionById("chartReset"), and
    // switching via the library's own native symbol-search UI instead of
    // our code (same result - rules out an integration bug on our side).
    // The only fix found that works is fully remounting the widget per
    // symbol change, which was rejected: it reintroduces the exact
    // multi-second reload/flicker this component's mount-once design exists
    // to avoid, on the single most common interaction on this page. Every
    // number a trader can act on (order panel bid/ask, margin, the actual
    // candles rendered) is independently sourced and confirmed correct -
    // this is a cosmetic legend-label bug, not a data-freshness or
    // execution-correctness one.
  }, [symbol]);

  // A reconnect after system sleep or a long-backgrounded tab means the
  // live-tick stream has a gap of unknown size - the forming candle the
  // chart was building before the drop is stale, and any bars that should
  // have closed in between never arrived at all. Resetting the datafeed's
  // cache and forcing a fresh getBars/subscribeBars round-trip is what
  // TradingView's own docs recommend for exactly this ("internet
  // connection issues") rather than just letting new ticks resume on top
  // of an increasingly wrong forming candle.
  useEffect(() => {
    function handleReconnect() {
      const widget = widgetRef.current;
      if (!widget) return;
      void widget.chartReady().then(() => {
        widget.resetCache();
        widget.activeChart().resetData();
      });
    }
    window.addEventListener(SOCKET_RECONNECTED_EVENT, handleReconnect);
    return () => window.removeEventListener(SOCKET_RECONNECTED_EVENT, handleReconnect);
  }, []);

  return (
    <>
      <Script
        id="tv-charting-library"
        src="/charting_library/charting_library.js"
        strategy="afterInteractive"
        // onLoad only ever fires once, on the real browser `load` event for
        // the script tag - Next.js dedupes the tag by src, so leaving this
        // page (route nav, or switching dashboard tabs) and coming back
        // remounts TVChartContainer without the script reloading, and
        // onLoad never fires again. scriptLoaded then stays permanently
        // false and the widget-mount effect below never runs, leaving the
        // container empty until a hard page refresh. onReady is next/script's
        // documented fix for exactly this: it fires on first load AND on
        // every subsequent remount.
        onReady={() => setScriptLoaded(true)}
      />
      <div ref={containerRef} className="h-full w-full" />
    </>
  );
}
