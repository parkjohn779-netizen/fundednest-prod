"use client";

import { useState } from "react";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Pager } from "@/components/ui/Pager";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { AccountPicker, PickableAccount } from "@/components/admin/AccountPicker";
import { Trade } from "@/lib/types";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { Download } from "lucide-react";

export default function AdminTradeHistoryPage() {
  const [account, setAccount] = useState<PickableAccount | null>(null);
  const [exporting, setExporting] = useState(false);
  const {
    items: trades,
    pagination,
    page,
    setPage,
    loading,
    error,
  } = usePaginatedFetch<Trade>(account ? `/trading/accounts/${account._id}/history` : null, 20, [account?._id]);

  async function exportStatement() {
    if (!account) return;
    setExporting(true);
    try {
      await api.download(`/trading/accounts/${account._id}/statement`, `trade-statement-${account.accountNumber}.csv`);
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
        {account && (
          <Button variant="secondary" size="sm" onClick={exportStatement} disabled={exporting}>
            <Download size={15} className="mr-1.5" />
            {exporting ? "Exporting..." : "Export Statement (CSV)"}
          </Button>
        )}
      </div>

      <AccountPicker selected={account} onSelect={setAccount} />

      {account ? (
        <Card>
          {error && (
            <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
              Couldn&apos;t load trade history ({error}).
            </div>
          )}
          {loading ? (
            <SkeletonTable rows={6} />
          ) : (
            <>
              <DataTable columns={columns} rows={trades} emptyLabel="No trades placed on this account" />
              <Pager pagination={pagination} page={page} onPageChange={setPage} />
            </>
          )}
        </Card>
      ) : (
        <Card>
          <p className="py-10 text-center text-sm text-muted-2">Search for an account above to view its trade history.</p>
        </Card>
      )}
    </div>
  );
}
