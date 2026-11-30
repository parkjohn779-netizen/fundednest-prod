"use client";

import { useState } from "react";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Pager } from "@/components/ui/Pager";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";

interface KycSubmission {
  _id: string;
  status: "pending" | "approved" | "rejected";
  userId: { fullName: string; email: string; country?: string } | null;
  documents: { kind: "identity" | "address"; filename: string }[];
  reviewNote?: string;
  createdAt: string;
}

const FILTERS = ["pending", "approved", "rejected"] as const;
const KIND_LABEL = { identity: "Identity document", address: "Proof of address" };

export default function AdminKycPage() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("pending");
  const { items, pagination, page, setPage, loading, error, reload } = usePaginatedFetch<KycSubmission>(`/kyc/admin?status=${filter}`, 20, [filter]);

  async function open(id: string, index: number) {
    try {
      await api.openFile(`/kyc/admin/${id}/documents/${index}`);
    } catch (err) {
      toast.error("Couldn't open the document", err instanceof ApiError ? err.message : undefined);
    }
  }

  async function review(id: string, decision: "approved" | "rejected") {
    const result = await confirmAction({
      title: decision === "approved" ? "Approve this identity?" : "Reject these documents?",
      confirmLabel: decision === "approved" ? "Approve" : "Reject",
      tone: decision === "rejected" ? "danger" : "default",
      requireReason: decision === "rejected",
      reasonLabel: "What the trader needs to fix",
    });
    if (!result.confirmed) return;
    try {
      await api.post(`/kyc/admin/${id}/review`, { decision, note: result.reason });
      toast.success(decision === "approved" ? "Identity approved" : "Documents rejected");
      reload();
    } catch (err) {
      toast.error("Review failed", err instanceof ApiError ? err.message : undefined);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Identity Checks</h1>
      <div className="flex gap-2">
        {FILTERS.map((f) => (
          <Button key={f} size="sm" variant={f === filter ? "primary" : "secondary"} onClick={() => setFilter(f)}>
            {f[0].toUpperCase() + f.slice(1)}
          </Button>
        ))}
      </div>

      <Card>
        {error && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load submissions ({error}).
          </div>
        )}
        {loading ? (
          <SkeletonTable rows={4} />
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-2">Nothing {filter}</p>
        ) : (
          <div className="divide-y divide-surface-border">
            {items.map((s) => (
              <div key={s._id} className="flex flex-wrap items-start justify-between gap-4 py-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">{s.userId?.fullName ?? "Unknown trader"}</p>
                    <Badge tone={s.status === "approved" ? "success" : s.status === "rejected" ? "danger" : "warning"}>{s.status}</Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {s.userId?.email} {s.userId?.country ? `· ${s.userId.country}` : ""} · submitted {new Date(s.createdAt).toLocaleString()}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-3">
                    {s.documents.map((d, i) => (
                      <button key={i} onClick={() => open(s._id, i)} className="text-xs font-medium text-accent-a hover:underline">
                        {KIND_LABEL[d.kind]}
                      </button>
                    ))}
                  </div>
                  {s.reviewNote && <p className="mt-2 text-xs text-muted">Note: {s.reviewNote}</p>}
                </div>
                {s.status === "pending" && (
                  <div className="flex shrink-0 gap-2">
                    <Button size="sm" variant="secondary" onClick={() => review(s._id, "rejected")}>
                      Reject
                    </Button>
                    <Button size="sm" onClick={() => review(s._id, "approved")}>
                      Approve
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        <Pager pagination={pagination} page={page} onPageChange={setPage} />
      </Card>
    </div>
  );
}
