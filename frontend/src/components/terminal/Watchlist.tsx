"use client";

import { memo, useState } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatPrice } from "@/lib/priceFormat";
import { Quote } from "@/hooks/useQuotes";

interface SymbolSpec {
  symbol: string;
  displayName: string;
  category: "forex" | "metal" | "crypto";
  priceDecimals?: number;
}

/**
 * Memoized so a tick for one symbol only re-renders that symbol's row, not
 * all ~30 - useQuotes() only replaces the ticked symbol's entry in the
 * quotes map (spreading the rest unchanged), so every other symbol's Quote
 * object reference is stable across a tick and this bails out via React's
 * default shallow prop comparison. Without this, every tick for any symbol
 * re-rendered and re-diffed the entire watchlist regardless of which price
 * actually moved.
 */
const WatchlistRow = memo(function WatchlistRow({
  spec,
  quote,
  selected,
  onSelect,
}: {
  spec: SymbolSpec;
  quote: Quote | undefined;
  selected: boolean;
  onSelect: (symbol: string) => void;
}) {
  return (
    <button
      onClick={() => onSelect(spec.symbol)}
      className={cn(
        "flex w-full items-center justify-between px-3 py-2.5 text-left hover:bg-surface-2",
        selected && "bg-accent-a/5 border-l-2 border-accent-a",
      )}
    >
      <div>
        <p className="text-sm font-medium text-foreground">{spec.symbol}</p>
        <p className="text-[10px] text-muted-2">{spec.displayName}</p>
      </div>
      {quote ? (
        <div className="text-right">
          <p className="font-mono text-xs text-foreground">{formatPrice(spec.symbol, quote.bid, spec.category, spec.priceDecimals)}</p>
          <p className="font-mono text-[10px] text-muted-2">{formatPrice(spec.symbol, quote.ask, spec.category, spec.priceDecimals)}</p>
        </div>
      ) : (
        <span className="text-[10px] text-muted-2">--</span>
      )}
    </button>
  );
});

export function Watchlist({
  symbols,
  quotes,
  selected,
  onSelect,
}: {
  symbols: SymbolSpec[];
  quotes: Record<string, Quote>;
  selected: string;
  onSelect: (symbol: string) => void;
}) {
  const [search, setSearch] = useState("");

  const filtered = symbols.filter(
    (s) => s.symbol.toLowerCase().includes(search.toLowerCase()) || s.displayName.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="flex h-full flex-col">
      <div className="relative border-b border-surface-border p-3">
        <Search size={14} className="absolute left-6 top-1/2 -translate-y-1/2 text-muted-2" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search symbols..."
          className="w-full rounded-[var(--radius)] border border-surface-border bg-surface-2 py-1.5 pl-8 pr-3 text-xs text-foreground outline-none focus:border-accent-a/50"
        />
      </div>
      <div className="flex-1 overflow-y-auto">
        {filtered.map((s) => (
          <WatchlistRow key={s.symbol} spec={s} quote={quotes[s.symbol]} selected={selected === s.symbol} onSelect={onSelect} />
        ))}
      </div>
    </div>
  );
}
