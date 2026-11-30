"use client";

import { useFetch } from "@/hooks/useFetch";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { StatTile } from "@/components/ui/StatTile";
import { Badge } from "@/components/ui/Badge";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Button } from "@/components/ui/Button";
import { PageLoadingSkeleton } from "@/components/ui/PageLoadingSkeleton";
import { toast } from "@/store/toastStore";
import { Copy, Gift, Users } from "lucide-react";

interface ReferralRecord {
  _id: string;
  referredUserId: { fullName: string; email: string } | null;
  status: "pending" | "qualified" | "paid";
  rewardAmount: number;
  createdAt: string;
}

interface ReferralData {
  code: string;
  totalEarned: number;
  referrals: ReferralRecord[];
}

const STATUS_TONE = { pending: "neutral", qualified: "success", paid: "accent" } as const;
const STATUS_LABEL = { pending: "Awaiting first purchase", qualified: "Earned — unpaid", paid: "Paid" } as const;

export default function ReferralsPage() {
  const { data, loading, error, reload } = useFetch<ReferralData>("/referrals/me");

  if (error) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold text-foreground">Referrals</h1>
        <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          Couldn&apos;t load your referral data ({error}).{" "}
          <button className="underline" onClick={() => reload()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (loading || !data) return <PageLoadingSkeleton withStats={false} />;

  const link = typeof window !== "undefined" ? `${window.location.origin}/register?ref=${data.code}` : "";

  function copyLink() {
    navigator.clipboard.writeText(link);
    toast.success("Referral link copied");
  }

  const columns: Column<ReferralRecord>[] = [
    { header: "Date", cell: (r) => new Date(r.createdAt).toLocaleDateString() },
    { header: "Referred Trader", cell: (r) => r.referredUserId?.fullName ?? "—" },
    { header: "Reward", cell: (r) => `$${r.rewardAmount.toLocaleString()}` },
    { header: "Status", cell: (r) => <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge> },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Referrals</h1>
      <p className="max-w-2xl text-sm text-muted">
        Share your link — when someone signs up and completes their first challenge purchase, you earn $10. No limit
        on how many people you can refer.
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatTile label="Total Earned" value={`$${data.totalEarned.toLocaleString()}`} icon={<Gift size={15} />} />
        <StatTile label="People Referred" value={data.referrals.length} icon={<Users size={15} />} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Your Referral Link</CardTitle>
        </CardHeader>
        <div className="flex items-center gap-2 rounded-[var(--radius)] border border-surface-border bg-surface-2 px-3.5 py-2.5">
          <code className="flex-1 overflow-x-auto whitespace-nowrap font-mono text-sm text-foreground">{link}</code>
          <Button size="sm" variant="secondary" onClick={copyLink}>
            <Copy size={14} className="mr-1.5" />
            Copy
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-2">
          Your code: <span className="font-mono font-semibold text-foreground">{data.code}</span>
        </p>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Referral History</CardTitle>
        </CardHeader>
        <DataTable columns={columns} rows={data.referrals} emptyLabel="No referrals yet — share your link to start earning" />
      </Card>
    </div>
  );
}
