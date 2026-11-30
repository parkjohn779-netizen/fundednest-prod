"use client";

import { memo, useState } from "react";
import { useFetch } from "@/hooks/useFetch";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Position, Trade } from "@/lib/types";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { toast } from "@/store/toastStore";
import { formatPrice } from "@/lib/priceFormat";
import { Quote } from "@/hooks/useQuotes";
import { quoteCurrencyToUsdRate } from "@/lib/quoteConversion";
import { ModifyPositionModal } from "./ModifyPositionModal";
import { ClosePositionModal } from "./ClosePositionModal";

const TABS = ["positions", "orders", "history"] as const;
type Tab = (typeof TABS)[number];

export interface SymbolSpecLite {
  symbol: string;
  contractSize: number;
  priceDecimals?: number;
  pipSize?: number;
}

interface PositionsPanelProps {
  accountId: string;
  quotes: Record<string, Quote>;
  symbols: SymbolSpecLite[];
  /** The account's minimum-holding rule, surfaced in the close modal as a countdown - enforcement itself is server-side. */
  minimumHoldingSeconds?: number;
}

/** Distance between the position's current price and a target (SL/TP) in pips - null when the symbol's pip size isn't known yet or there's no live quote to measure from. */
function pipsFromCurrentQuote(p: Position, target: number | undefined, quote: Quote | undefined, spec: SymbolSpecLite | undefined): number | null {
  if (target === undefined) return null;
  if (!spec?.pipSize || !quote) return null;
  const current = p.side === "buy" ? quote.bid : quote.ask;
  return Math.abs(current - target) / spec.pipSize;
}

function liveUnrealizedPnl(p: Position, quotes: Record<string, Quote>, symbols: SymbolSpecLite[]): number | null {
  const quote = quotes[p.symbol];
  const spec = symbols.find((s) => s.symbol === p.symbol);
  if (!quote || !spec || p.openPrice === undefined) return null;
  const rate = quoteCurrencyToUsdRate(p.symbol, quotes);
  if (rate === undefined) return null;
  // Closing a buy fills at bid, closing a sell fills at ask.
  const closePrice = p.side === "buy" ? quote.bid : quote.ask;
  const direction = p.side === "buy" ? 1 : -1;
  return (closePrice - p.openPrice) * direction * spec.contractSize * p.lotSize * rate;
}

/**
 * Each of these position-row cells is memoized on the single quote for that
 * row's own symbol, not the whole quotes map - useQuotes() gives every
 * untouched symbol's Quote a stable reference across a tick (only the
 * ticked symbol's entry changes), so a position in EURUSD no longer
 * re-renders its price/SL/TP/PnL cells on every tick for the other ~30
 * watched symbols, only on ticks for its own. Mirrors the same reasoning
 * Watchlist's row memoization already uses for the same underlying map.
 */
const CurrentPriceCell = memo(function CurrentPriceCell({
  symbol,
  side,
  quote,
  decimals,
}: {
  symbol: string;
  side: Position["side"];
  quote: Quote | undefined;
  decimals: number | undefined;
}) {
  if (!quote) return <>--</>;
  return <span className="font-mono tabular-nums">{formatPrice(symbol, side === "buy" ? quote.bid : quote.ask, undefined, decimals)}</span>;
});

// P/L needs a currency-conversion cross-pair lookup, so it can't be scoped
// to a single symbol's quote the same way the cells above are - memoizing
// on the already-computed number at least skips this cell's own DOM diff
// when the figure hasn't actually moved, even though the surrounding row's
// render function (and the conversion-rate lookup itself) still re-runs.
const PnlCell = memo(function PnlCell({ pnl }: { pnl: number | null }) {
  if (pnl === null) return <>--</>;
  return (
    <span className={cn("font-mono tabular-nums", pnl > 0 ? "text-success" : pnl < 0 ? "text-danger" : "text-muted")}>
      {pnl >= 0 ? "+" : ""}
      {pnl.toFixed(2)}
    </span>
  );
});

const TargetPriceCell = memo(function TargetPriceCell({
  position,
  target,
  quote,
  spec,
  decimals,
  trailingStopPips,
}: {
  position: Position;
  target: number | undefined;
  quote: Quote | undefined;
  spec: SymbolSpecLite | undefined;
  decimals: number | undefined;
  trailingStopPips?: number;
}) {
  const pips = pipsFromCurrentQuote(position, target, quote, spec);
  return (
    <span className="inline-flex items-center gap-1.5">
      {target !== undefined ? (
        <span>
          {formatPrice(position.symbol, target, undefined, decimals)}
          {pips !== null && <span className="ml-1 text-[10px] text-muted-2">({pips.toFixed(1)}p)</span>}
        </span>
      ) : (
        "--"
      )}
      {trailingStopPips !== undefined && (
        <span title={`Trailing ${trailingStopPips} pips`} className="rounded bg-accent-a/10 px-1 py-0.5 text-[9px] font-semibold uppercase text-accent-a">
          trail {trailingStopPips}
        </span>
      )}
    </span>
  );
});

export function PositionsPanel({ accountId, quotes, symbols, minimumHoldingSeconds }: PositionsPanelProps) {
  const decimalsFor = (symbol: string) => symbols.find((s) => s.symbol === symbol)?.priceDecimals;
  const [tab, setTab] = useState<Tab>("positions");
  const [modifyTarget, setModifyTarget] = useState<Position | null>(null);
  const [closeTarget, setCloseTarget] = useState<Position | null>(null);

  const { data: positions, reload: reloadPositions } = useFetch<Position[]>(`/trading/accounts/${accountId}/positions`, [accountId]);
  const { data: orders, reload: reloadOrders } = useFetch<Position[]>(`/trading/accounts/${accountId}/orders`, [accountId]);
  // This history endpoint now returns the shared paginated shape
  // ({items, pagination}) - this embedded tab just shows the most recent
  // page of it (the full paginated view lives at /dashboard/trade-history),
  // so a plain higher limit here rather than wiring up its own pager.
  const { data: historyPage, reload: reloadHistory } = useFetch<{ items: Trade[] }>(`/trading/accounts/${accountId}/history?limit=50`, [accountId]);
  const history = historyPage?.items;

  useSocketEvent<{ accountId: string }>("trade:update", (payload) => {
    if (payload.accountId === accountId) {
      reloadPositions();
      reloadOrders();
      reloadHistory();
    }
  });

  function closeModals() {
    setModifyTarget(null);
    setCloseTarget(null);
    reloadPositions();
    // The modify modal serves pending orders too now - a trigger-price
    // change must show up in the orders tab even if the socket echo of the
    // mutation is delayed or the socket is down.
    reloadOrders();
  }

  async function cancelOrder(positionId: string) {
    try {
      await api.post(`/trading/orders/${positionId}/cancel`);
      toast.success("Order cancelled");
      reloadOrders();
    } catch (err) {
      toast.error("Failed to cancel order", err instanceof ApiError ? err.message : undefined);
    }
  }

  const positionColumns: Column<Position>[] = [
    { header: "Symbol", cell: (p) => p.symbol },
    { header: "Side", cell: (p) => <Badge tone={p.side === "buy" ? "success" : "danger"}>{p.side}</Badge> },
    { header: "Lots", cell: (p) => p.lotSize },
    { header: "Open Price", cell: (p) => (p.openPrice !== undefined ? formatPrice(p.symbol, p.openPrice, undefined, decimalsFor(p.symbol)) : "--") },
    {
      header: "Current",
      cell: (p) => <CurrentPriceCell symbol={p.symbol} side={p.side} quote={quotes[p.symbol]} decimals={decimalsFor(p.symbol)} />,
    },
    {
      header: "SL",
      cell: (p) => (
        <TargetPriceCell
          position={p}
          target={p.stopLoss}
          quote={quotes[p.symbol]}
          spec={symbols.find((s) => s.symbol === p.symbol)}
          decimals={decimalsFor(p.symbol)}
          trailingStopPips={p.trailingStopPips}
        />
      ),
    },
    {
      header: "TP",
      cell: (p) => {
        if (p.takeProfit === undefined) return "--";
        return (
          <TargetPriceCell position={p} target={p.takeProfit} quote={quotes[p.symbol]} spec={symbols.find((s) => s.symbol === p.symbol)} decimals={decimalsFor(p.symbol)} />
        );
      },
    },
    {
      header: "P/L",
      cell: (p) => <PnlCell pnl={liveUnrealizedPnl(p, quotes, symbols)} />,
    },
    {
      header: "Action",
      cell: (p) => (
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setModifyTarget(p)}>
            Modify
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setCloseTarget(p)}>
            Close
          </Button>
        </div>
      ),
    },
  ];

  const orderColumns: Column<Position>[] = [
    { header: "Symbol", cell: (p) => p.symbol },
    { header: "Side", cell: (p) => <Badge tone={p.side === "buy" ? "success" : "danger"}>{p.side}</Badge> },
    { header: "Type", cell: (p) => <span className="capitalize">{p.orderType}</span> },
    { header: "Lots", cell: (p) => p.lotSize },
    { header: "Trigger Price", cell: (p) => (p.requestedPrice !== undefined ? formatPrice(p.symbol, p.requestedPrice, undefined, decimalsFor(p.symbol)) : "--") },
    { header: "SL", cell: (p) => (p.stopLoss !== undefined ? formatPrice(p.symbol, p.stopLoss, undefined, decimalsFor(p.symbol)) : "--") },
    { header: "TP", cell: (p) => (p.takeProfit !== undefined ? formatPrice(p.symbol, p.takeProfit, undefined, decimalsFor(p.symbol)) : "--") },
    {
      header: "Action",
      cell: (p) => (
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setModifyTarget(p)}>
            Modify
          </Button>
          <Button size="sm" variant="secondary" onClick={() => cancelOrder(p._id)}>
            Cancel
          </Button>
        </div>
      ),
    },
  ];

  const historyColumns: Column<Trade>[] = [
    { header: "Date", cell: (t) => new Date(t.createdAt).toLocaleTimeString() },
    { header: "Symbol", cell: (t) => t.symbol },
    { header: "Action", cell: (t) => <span className="capitalize">{t.action.replace("_", " ")}</span> },
    { header: "Lots", cell: (t) => t.lotSize },
    { header: "Price", cell: (t) => formatPrice(t.symbol, t.price, undefined, decimalsFor(t.symbol)) },
    {
      header: "P/L",
      cell: (t) => <span className={t.pnl > 0 ? "text-success" : t.pnl < 0 ? "text-danger" : "text-muted"}>{t.pnl.toFixed(2)}</span>,
    },
    {
      header: "Fees",
      cell: (t) => {
        const fees = (t.commission ?? 0) + (t.swap ?? 0);
        if (fees === 0) return "--";
        return <span className="text-danger">-{Math.abs(fees).toFixed(2)}</span>;
      },
    },
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="flex border-b border-surface-border">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              "px-4 py-2.5 text-xs font-medium capitalize",
              tab === t ? "border-b-2 border-accent-a text-accent-a" : "text-muted-2 hover:text-foreground",
            )}
          >
            {t === "orders" ? "Pending Orders" : t}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-auto p-2">
        {tab === "positions" && <DataTable columns={positionColumns} rows={positions ?? []} emptyLabel="No open positions" />}
        {tab === "orders" && <DataTable columns={orderColumns} rows={orders ?? []} emptyLabel="No pending orders" />}
        {tab === "history" && <DataTable columns={historyColumns} rows={history ?? []} emptyLabel="No trade history yet" />}
      </div>

      <ModifyPositionModal position={modifyTarget} quote={modifyTarget ? quotes[modifyTarget.symbol] : undefined} onClose={closeModals} />
      <ClosePositionModal position={closeTarget} minimumHoldingSeconds={minimumHoldingSeconds} onClose={closeModals} />
    </div>
  );
}
