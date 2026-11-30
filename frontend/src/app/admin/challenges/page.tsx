"use client";

import { useFetch } from "@/hooks/useFetch";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Button } from "@/components/ui/Button";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";

interface ChallengePlanRow {
  _id: string;
  name: string;
  challengeType: string;
  accountSize: number;
  priceUsd: number;
  profitTargetPhase1: number;
  profitTargetPhase2?: number;
  isActive: boolean;
}

export default function AdminChallengesPage() {
  const { data, loading, error, reload } = useFetch<ChallengePlanRow[]>("/challenges");

  async function toggleActive(plan: ChallengePlanRow) {
    // Deactivating a plan pulls a priced product off checkout entirely -
    // every other toggle of similar consequence in the admin panel (coupons,
    // account suspend/freeze) confirms first; this one didn't.
    const result = await confirmAction({
      title: plan.isActive ? `Deactivate "${plan.name}"?` : `Activate "${plan.name}"?`,
      description: plan.isActive ? "Traders will no longer be able to purchase this challenge plan." : undefined,
      confirmLabel: plan.isActive ? "Deactivate" : "Activate",
      tone: plan.isActive ? "danger" : "default",
    });
    if (!result.confirmed) return;

    try {
      await api.patch(`/challenges/${plan._id}/active`, { isActive: !plan.isActive });
      toast.success(`Plan ${plan.isActive ? "deactivated" : "activated"}`);
      reload();
    } catch (err) {
      toast.error("Failed to update plan", err instanceof ApiError ? err.message : undefined);
    }
  }

  const columns: Column<ChallengePlanRow>[] = [
    { header: "Plan", cell: (p) => p.name },
    { header: "Type", cell: (p) => <span className="capitalize">{p.challengeType.replace(/_/g, " ")}</span> },
    { header: "Size", cell: (p) => `$${p.accountSize.toLocaleString()}` },
    { header: "Price", cell: (p) => `$${p.priceUsd.toLocaleString()}` },
    { header: "Target", cell: (p) => (p.profitTargetPhase1 ? `${p.profitTargetPhase1}%${p.profitTargetPhase2 ? ` → ${p.profitTargetPhase2}%` : ""}` : "N/A") },
    { header: "Status", cell: (p) => <Badge tone={p.isActive ? "success" : "neutral"}>{p.isActive ? "Active" : "Inactive"}</Badge> },
    {
      header: "Actions",
      cell: (p) => (
        <Button size="sm" variant="secondary" onClick={() => toggleActive(p)}>
          {p.isActive ? "Deactivate" : "Activate"}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Challenge Plans</h1>
      <Card>
        {error && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load challenge plans ({error}).
          </div>
        )}
        {loading ? <SkeletonTable rows={5} /> : <DataTable columns={columns} rows={data ?? []} emptyLabel="No challenge plans" />}
      </Card>
    </div>
  );
}
