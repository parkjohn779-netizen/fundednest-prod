"use client";

import { useState } from "react";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Pager } from "@/components/ui/Pager";
import { Button } from "@/components/ui/Button";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";

interface AdminReferral {
  _id: string;
  referrerId: { fullName: string; email: string } | null;
  referredUserId: { fullName: string; email: string } | null;
  status: "pending" | "qualified" | "paid";
  rewardAmount: number;
  createdAt: string;
}

const STATUS_TONE = { pending: "neutral", qualified: "warning", paid: "success" } as const;

export default function AdminReferralsPage() {
  const { items: referrals, pagination, page, setPage, loading, error, reload } = usePaginatedFetch<AdminReferral>("/referrals/admin/all");
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function markPaid(referral: AdminReferral) {
    const result = await confirmAction({
      title: `Mark $${referral.rewardAmount.toLocaleString()} as paid to ${referral.referrerId?.fullName ?? "this referrer"}?`,
      confirmLabel: "Mark Paid",
      description: "This confirms you've already transferred the reward outside the system.",
    });
    if (!result.confirmed) return;

    setPendingId(referral._id);
    try {
      await api.post(`/referrals/admin/${referral._id}/mark-paid`);
      toast.success("Referral marked as paid");
      reload();
    } catch (err) {
      toast.error("Failed to update referral", err instanceof ApiError ? err.message : undefined);
    } finally {
      setPendingId(null);
    }
  }

  const columns: Column<AdminReferral>[] = [
    { header: "Date", cell: (r) => new Date(r.createdAt).toLocaleDateString() },
    { header: "Referrer", cell: (r) => r.referrerId?.fullName ?? "—" },
    { header: "Referred", cell: (r) => r.referredUserId?.fullName ?? "—" },
    { header: "Reward", cell: (r) => `$${r.rewardAmount.toLocaleString()}` },
    { header: "Status", cell: (r) => <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge> },
    {
      header: "Actions",
      cell: (r) =>
        r.status === "qualified" && (
          <Button size="sm" variant="secondary" onClick={() => markPaid(r)} disabled={pendingId === r._id}>
            {pendingId === r._id ? "Marking..." : "Mark Paid"}
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Referrals</h1>
      <Card>
        {error && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load referrals ({error}).
          </div>
        )}
        {loading ? (
          <SkeletonTable rows={6} />
        ) : (
          <>
            <DataTable columns={columns} rows={referrals} emptyLabel="No referrals yet" />
            <Pager pagination={pagination} page={page} onPageChange={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}
