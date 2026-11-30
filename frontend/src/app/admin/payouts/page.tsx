"use client";

import { useState } from "react";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { Card } from "@/components/ui/Card";
import { Badge, statusTone } from "@/components/ui/Badge";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Pager } from "@/components/ui/Pager";
import { Button } from "@/components/ui/Button";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";
import { PayoutShowcasePanel } from "@/components/admin/PayoutShowcasePanel";
import { RecordHistoricalPayoutModal } from "@/components/admin/RecordHistoricalPayoutModal";

interface AdminPayout {
  _id: string;
  userId: { fullName: string; email: string };
  tradingAccountId: { accountNumber: string };
  requestedAmount: number;
  traderShare: number;
  firmShare: number;
  status: string;
  payoutMethod?: "bank_transfer" | "crypto_wallet";
  payoutDestination?: string;
  createdAt: string;
}

export default function AdminPayoutsPage() {
  const { items: payouts, pagination, page, setPage, loading, error, reload } = usePaginatedFetch<AdminPayout>("/payouts");
  const [historicalOpen, setHistoricalOpen] = useState(false);
  // Bumped after a backfill so the showcase panel refetches and the new
  // certificate is immediately publishable without a page reload.
  const [showcaseKey, setShowcaseKey] = useState(0);

  // Staff sockets auto-join the admin room - refresh when a new payout
  // request comes in instead of requiring a manual reload.
  useSocketEvent("admin:payout_alert", () => reload());

  async function review(id: string, decision: "approved" | "rejected") {
    // Rejecting a trader's payout without saying why isn't a reasonable
    // admin action - approving one is fine with just an optional note. The
    // dialog previously labeled this "Notes (optional)" for both decisions
    // while requiring it either way (requireReason disables Confirm until
    // something's typed), so an approval was silently blocked on a note the
    // label promised wasn't needed.
    const result = await confirmAction({
      title: decision === "approved" ? "Approve this payout?" : "Reject this payout?",
      confirmLabel: decision === "approved" ? "Approve" : "Reject",
      tone: decision === "rejected" ? "danger" : "default",
      requireReason: decision === "rejected",
      reasonLabel: decision === "rejected" ? "Reason for rejection" : "Notes (optional)",
    });
    if (!result.confirmed) return;

    try {
      await api.post(`/payouts/${id}/review`, { decision, notes: result.reason });
      toast.success(`Payout ${decision}`);
      reload();
    } catch (err) {
      toast.error("Failed to review payout", err instanceof ApiError ? err.message : undefined);
    }
  }

  async function markPaid(id: string) {
    const result = await confirmAction({
      title: "Mark this payout as paid?",
      confirmLabel: "Mark Paid",
      requireReason: true,
      reasonLabel: "Payment reference (UTR, UPI ref or transaction id)",
    });
    if (!result.confirmed) return;

    try {
      await api.post(`/payouts/${id}/mark-paid`, { paymentReference: result.reason });
      toast.success("Payout marked as paid");
      reload();
    } catch (err) {
      toast.error("Failed to mark paid", err instanceof ApiError ? err.message : undefined);
    }
  }

  const columns: Column<AdminPayout>[] = [
    { header: "Date", cell: (p) => new Date(p.createdAt).toLocaleDateString() },
    { header: "Trader", cell: (p) => p.userId?.fullName ?? "—" },
    { header: "Account", cell: (p) => p.tradingAccountId?.accountNumber ?? "—" },
    { header: "Requested", cell: (p) => `$${p.requestedAmount.toLocaleString()}` },
    { header: "Trader Share", cell: (p) => `$${p.traderShare.toLocaleString()}` },
    { header: "Firm Share", cell: (p) => `$${p.firmShare.toLocaleString()}` },
    {
      header: "Pay To",
      cell: (p) =>
        p.payoutDestination ? (
          <div className="max-w-[220px]">
            <p className="text-xs font-medium text-foreground">
              {p.payoutMethod === "crypto_wallet" ? "Crypto Wallet" : "Bank Transfer"}
            </p>
            <p className="whitespace-pre-wrap break-words text-xs text-muted">{p.payoutDestination}</p>
          </div>
        ) : (
          "—"
        ),
    },
    { header: "Status", cell: (p) => <Badge tone={statusTone(p.status)}>{p.status.replace("_", " ")}</Badge> },
    {
      header: "Actions",
      cell: (p) => (
        <div className="flex gap-2">
          {p.status === "requested" && (
            <>
              <Button size="sm" onClick={() => review(p._id, "approved")}>
                Approve
              </Button>
              <Button size="sm" variant="danger" onClick={() => review(p._id, "rejected")}>
                Reject
              </Button>
            </>
          )}
          {p.status === "approved" && (
            <Button size="sm" variant="secondary" onClick={() => markPaid(p._id)}>
              Mark Paid
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-foreground">Payouts</h1>
        <Button variant="secondary" onClick={() => setHistoricalOpen(true)}>
          Record historical payout
        </Button>
      </div>
      <Card>
        {error && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load payouts ({error}).
          </div>
        )}
        {loading ? (
          <SkeletonTable rows={6} />
        ) : (
          <>
            <DataTable columns={columns} rows={payouts} emptyLabel="No payout requests" />
            <Pager pagination={pagination} page={page} onPageChange={setPage} />
          </>
        )}
      </Card>

      <PayoutShowcasePanel key={showcaseKey} />

      {/* Mounted only while open so each session starts from clean state. */}
      {historicalOpen && (
      <RecordHistoricalPayoutModal
        open
        onClose={() => setHistoricalOpen(false)}
        onRecorded={() => {
          reload();
          setShowcaseKey((k) => k + 1);
        }}
      />
      )}
    </div>
  );
}
