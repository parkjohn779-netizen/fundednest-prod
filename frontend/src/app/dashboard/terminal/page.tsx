"use client";

import { useCallback, useState } from "react";
import { useAccounts } from "@/hooks/useAccounts";
import { useQuotes } from "@/hooks/useQuotes";
import { useFetch } from "@/hooks/useFetch";
import { TVChartContainer } from "@/components/terminal/TVChartContainer";
import { Watchlist } from "@/components/terminal/Watchlist";
import { OrderPanel } from "@/components/terminal/OrderPanel";
import { PositionsPanel } from "@/components/terminal/PositionsPanel";
import { AccountSummaryBar } from "@/components/terminal/AccountSummaryBar";
import { EmptyAccountState } from "@/components/dashboard/EmptyAccountState";
import { CenteredSpinner } from "@/components/ui/CenteredSpinner";
import { isQuoteStale } from "@/lib/quoteFreshness";
import { accountBlockReason } from "@/lib/accountStatus";
import { cn } from "@/lib/cn";

const MOBILE_VIEWS = ["watchlist", "chart", "trade"] as const;
type MobileView = (typeof MOBILE_VIEWS)[number];

interface SymbolSpec {
  symbol: string;
  displayName: string;
  category: "forex" | "metal" | "crypto";
  contractSize: number;
  priceDecimals: number;
  pipSize: number;
  spreadPips: number;
  maxLeverage?: number;
}

export default function TerminalPage() {
  const { accounts, selectedAccount, loading, error } = useAccounts();
  const { data: symbols } = useFetch<SymbolSpec[]>("/market-data/symbols");
  const quotes = useQuotes();
  const [activeSymbol, setActiveSymbol] = useState("XAUUSD");
  const [mobileView, setMobileView] = useState<MobileView>("chart");

  // Stable across every render (including the one caused by every quote
  // tick) so WatchlistRow's memoization actually holds - an inline arrow
  // function here would be a new reference on every tick and defeat it.
  const handleSelectSymbol = useCallback((symbol: string) => {
    setActiveSymbol(symbol);
    setMobileView("chart");
  }, []);

  if (loading) return <CenteredSpinner className="flex h-[calc(100dvh-4rem)] items-center justify-center" />;
  if (error) {
    return (
      <div className="flex h-[calc(100dvh-4rem)] items-center justify-center px-4">
        <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          Couldn&apos;t load your accounts ({error}).
        </div>
      </div>
    );
  }
  if (accounts.length === 0 || !selectedAccount) return <EmptyAccountState />;

  const activeSymbolSpec = (symbols ?? []).find((s) => s.symbol === activeSymbol);
  const activeQuote = quotes[activeSymbol];

  return (
    <div className="-m-4 flex h-[calc(100dvh-4rem)] flex-col lg:-m-8">
      <AccountSummaryBar account={selectedAccount} />

      {/* Watchlist and Order Panel are full desktop-only sidebars - on
          narrower screens they'd have nowhere to go, so below `lg` this tab
          bar swaps which single panel occupies the screen instead of
          silently hiding order placement entirely. */}
      <div role="tablist" aria-label="Terminal view" className="flex border-b border-surface-border lg:hidden">
        {MOBILE_VIEWS.map((v) => (
          <button
            key={v}
            role="tab"
            aria-selected={mobileView === v}
            onClick={() => setMobileView(v)}
            className={cn(
              "flex-1 px-4 py-2.5 text-xs font-medium capitalize",
              mobileView === v ? "border-b-2 border-accent-a text-accent-a" : "text-muted-2 hover:text-foreground",
            )}
          >
            {v === "trade" ? "Trade" : v}
          </button>
        ))}
      </div>

      <div className="grid flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[240px_1fr_280px]">
        <div className={cn("overflow-y-auto border-r border-surface-border lg:block", mobileView === "watchlist" ? "block" : "hidden lg:block")}>
          <Watchlist symbols={symbols ?? []} quotes={quotes} selected={activeSymbol} onSelect={handleSelectSymbol} />
        </div>

        <div className={cn("flex-col overflow-hidden", mobileView === "chart" ? "flex" : "hidden lg:flex")}>
          <div className="flex-1 min-h-0">
            <TVChartContainer symbol={activeSymbol} />
          </div>
          <div className="h-56 border-t border-surface-border">
            <PositionsPanel
              accountId={selectedAccount._id}
              quotes={quotes}
              symbols={symbols ?? []}
              minimumHoldingSeconds={selectedAccount.ruleSet.minimumHoldingSeconds}
            />
          </div>
        </div>

        <div className={cn("border-l border-surface-border lg:block overflow-y-auto", mobileView === "trade" ? "block" : "hidden lg:block")}>
          <OrderPanel
            // Stop loss/take profit/trigger price are absolute prices, not
            // relative offsets - left mounted across a symbol switch, a
            // value typed for the old symbol (e.g. a EURUSD stop loss of
            // 1.08) can silently pass the buy/sell-side directional check
            // on a wildly different-scale new symbol (XAUUSD at ~2400)
            // while being functionally no stop at all. Remounting on every
            // symbol switch clears all of OrderPanel's local form state.
            key={activeSymbol}
            accountId={selectedAccount._id}
            symbol={activeSymbol}
            quote={quotes[activeSymbol]}
            quotes={quotes}
            maxLotSize={Math.min(
              selectedAccount.ruleSet.maxLotSize,
              selectedAccount.ruleSet.symbolMaxLots?.[activeSymbol] ?? Number.POSITIVE_INFINITY,
            )}
            accountLeverage={selectedAccount.leverage}
            symbolSpec={activeSymbolSpec}
            quoteStale={activeQuote && activeSymbolSpec ? isQuoteStale(activeSymbolSpec.category, activeQuote.timestamp) : false}
            accountStatus={selectedAccount.status}
            blockReason={accountBlockReason(selectedAccount)}
            onOrderPlaced={() => setMobileView("chart")}
          />
        </div>
      </div>
    </div>
  );
}
