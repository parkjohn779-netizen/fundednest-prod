"use client";

import { useState } from "react";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { TradingAccount } from "@/lib/types";

export function AccountSummaryBar({ account }: { account: TradingAccount }) {
  const [live, setLive] = useState({ balance: account.balance, equity: account.equity, floatingPnl: 0 });

  useSocketEvent<{ accountId: string; balance: number; equity: number; floatingPnl: number }>("account:equity_update", (payload) => {
    if (payload.accountId === account._id) {
      setLive({ balance: payload.balance, equity: payload.equity, floatingPnl: payload.floatingPnl });
    }
  });

  const items = [
    { label: "Balance", value: `$${live.balance.toLocaleString(undefined, { maximumFractionDigits: 2 })}` },
    { label: "Equity", value: `$${live.equity.toLocaleString(undefined, { maximumFractionDigits: 2 })}` },
    {
      label: "Floating P/L",
      value: `${live.floatingPnl >= 0 ? "+" : ""}$${live.floatingPnl.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
      tone: live.floatingPnl >= 0 ? "text-success" : "text-danger",
    },
    { label: "Leverage", value: `1:${account.leverage}` },
  ];

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-surface-border bg-surface/60 px-4 py-2.5">
      {items.map((item, i) => (
        <div key={item.label} className={i > 0 ? "border-l border-surface-border pl-6" : ""}>
          <p className="text-[10px] uppercase tracking-wide text-muted-2">{item.label}</p>
          <p className={`font-mono text-sm font-semibold tabular-nums ${item.tone ?? "text-foreground"}`}>{item.value}</p>
        </div>
      ))}
    </div>
  );
}
