"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { getSocket, SOCKET_RECONNECTED_EVENT } from "@/lib/socket";
import { useAuthStore } from "@/store/authStore";

export interface Quote {
  symbol: string;
  bid: number;
  ask: number;
  timestamp: number;
}

export function useQuotes() {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const accessToken = useAuthStore((s) => s.accessToken);

  useEffect(() => {
    function refetch() {
      api.get<Quote[]>("/market-data/quotes").then((data) => {
        setQuotes(Object.fromEntries(data.map((q) => [q.symbol, q])));
      });
    }
    refetch();
    // A reconnect (system sleep, dropped network, a long-backgrounded tab)
    // means every symbol's price is however stale it was when the
    // connection died - ticks resuming only updates whatever happens to
    // trade next, not everything that was missed. Re-fetching the full
    // snapshot on reconnect is what actually clears that staleness instead
    // of leaving quiet symbols frozen until they next happen to move.
    window.addEventListener(SOCKET_RECONNECTED_EVENT, refetch);
    return () => window.removeEventListener(SOCKET_RECONNECTED_EVENT, refetch);
  }, []);

  // Ticks that have arrived since the last paint, keyed by symbol so a symbol
  // that ticks several times within one frame collapses to its newest price.
  const pendingRef = useRef<Record<string, Quote>>({});
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    const socket = getSocket(accessToken);

    /**
     * Quote ticks are coalesced into animation frames rather than each one
     * setting state directly.
     *
     * The six crypto pairs alone deliver ~136 ticks/second (BTCUSD ~2400/min,
     * ETHUSD ~2300/min, XRPUSD ~2000/min...). One setState per tick meant the
     * terminal re-rendered its whole tree well over a hundred times a second,
     * which traders reported as the screen "blinking"/"flickering" and, worse,
     * as being unable to click through to close a position - the tree was
     * being rebuilt faster than a click could land on it.
     *
     * Batching per frame caps that at the display refresh rate (~60/s) and
     * collapses every tick that arrived in between into a single state write.
     * Nothing is dropped: the newest price per symbol always survives. This is
     * a rendering change only - execution and P&L price off the server's
     * quotes, never off this state - so no fill, stop or equity figure moves
     * because of it.
     *
     * requestAnimationFrame is deliberate over a timer: it pauses entirely in
     * a backgrounded tab (no wasted renders), and the accumulated batch
     * flushes on the first frame after the tab is focused again.
     */
    function handleTick(quote: Quote) {
      pendingRef.current[quote.symbol] = quote;
      if (frameRef.current !== null) return;
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null;
        const batch = pendingRef.current;
        pendingRef.current = {};
        setQuotes((prev) => ({ ...prev, ...batch }));
      });
    }

    socket.on("quote:tick", handleTick);
    return () => {
      socket.off("quote:tick", handleTick);
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
  }, [accessToken]);

  return quotes;
}
