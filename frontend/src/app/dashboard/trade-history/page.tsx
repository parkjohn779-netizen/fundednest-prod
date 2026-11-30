"use client";

import { useState } from "react";
import { useAccounts } from "@/hooks/useAccounts";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Pager } from "@/components/ui/Pager";
import { EmptyAccountState } from "@/components/dashboard/EmptyAccountState";
import { PageLoadingSkeleton } from "@/components/ui/PageLoadingSkeleton";
import { Trade } from "@/lib/types";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { Download } from "lucide-react";

export default function TradeHistoryPage() {
  const { accounts, selectedAccount, loading, error: accountsError } = useAccounts();
  const {
    items: trades,
    pagination,
    page,
    setPage,
    error: tradesError,
  } = usePaginatedFetch<Trade>(selectedAccount ? `/trading/accounts/${selectedAccount._id}/history` : null, 20, [selectedAccount?._id]);
  const [exporting, setExporting] = useState(false);

  if (loading) return <PageLoadingSkeleton withStats={false} />;
  if (accountsError) {
    return (
      <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
        Couldn&apos;t load your accounts ({accountsError}).
      </div>
    );
  }
  if (accounts.length === 0 || !selectedAccount) return <EmptyAccountState />;

  async function exportStatement() {
    if (!selectedAccount) return;
    setExporting(true);
    try {
      await api.download(
        `/trading/accounts/${selectedAccount._id}/statement`,
        `trade-statement-${selectedAccount.accountNumber}.csv`,
      );
    } catch (err) {
      toast.error("Failed to export statement", err instanceof ApiError ? err.message : undefined);
    } finally {
      setExporting(false);
    }
  }

  const columns: Column<Trade>[] = [
    { header: "Date", cell: (t) => new Date(t.createdAt).toLocaleString() },
    { header: "Symbol", cell: (t) => t.symbol },
    { header: "Side", cell: (t) => <Badge tone={t.side === "buy" ? "success" : "danger"}>{t.side}</Badge> },
    { header: "Action", cell: (t) => <span className="capitalize">{t.action}</span> },
    { header: "Lot Size", cell: (t) => t.lotSize },
    { header: "Price", cell: (t) => t.price.toFixed(5) },
    {
      header: "P/L",
      cell: (t) => (
        <span className={t.pnl > 0 ? "text-success" : t.pnl < 0 ? "text-danger" : "text-muted"}>
          {t.pnl >= 0 ? "+" : ""}
          {t.pnl.toFixed(2)}
        </span>
      ),
    },
    { header: "Balance After", cell: (t) => `$${t.balanceAfter.toLocaleString(undefined, { maximumFractionDigits: 2 })}` },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-foreground">Trade History</h1>
        <Button variant="secondary" size="sm" onClick={exportStatement} disabled={exporting}>
          <Download size={15} className="mr-1.5" />
          {exporting ? "Exporting..." : "Export Statement (CSV)"}
        </Button>
      </div>
      <Card>
        {tradesError && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load trade history ({tradesError}).
          </div>
        )}
        <DataTable columns={columns} rows={trades} emptyLabel="No trades placed yet" />
        <Pager pagination={pagination} page={page} onPageChange={setPage} />
      </Card>
    </div>
  );
}
