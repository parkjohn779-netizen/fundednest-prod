"use client";

import { useState } from "react";
import Link from "next/link";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Pager } from "@/components/ui/Pager";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";

interface Trader {
  _id: string;
  fullName: string;
  email: string;
  status: string;
  createdAt: string;
  lastLoginAt?: string;
}

export default function TradersPage() {
  const [search, setSearch] = useState("");
  const {
    items: traders,
    pagination,
    page,
    setPage,
    loading,
    error,
    reload,
  } = usePaginatedFetch<Trader>(`/users?search=${encodeURIComponent(search)}`, 20, [search]);

  async function reactivate(userId: string) {
    const result = await confirmAction({
      title: "Reactivate this trader?",
      description: "Their account access will be restored immediately.",
      confirmLabel: "Reactivate",
    });
    if (!result.confirmed) return;

    try {
      await api.post(`/fraud-engine/users/${userId}/reactivate`, { reason: result.reason ?? "" });
      toast.success("User reactivated");
      reload();
    } catch (err) {
      toast.error("Failed to reactivate user", err instanceof ApiError ? err.message : undefined);
    }
  }

  const columns: Column<Trader>[] = [
    {
      header: "Name",
      cell: (t) => (
        <Link href={`/admin/traders/${t._id}`} className="text-accent-a hover:underline">
          {t.fullName}
        </Link>
      ),
    },
    { header: "Email", cell: (t) => t.email },
    { header: "Status", cell: (t) => <Badge tone={statusTone(t.status)}>{t.status}</Badge> },
    { header: "Joined", cell: (t) => new Date(t.createdAt).toLocaleDateString() },
    { header: "Last Login", cell: (t) => (t.lastLoginAt ? new Date(t.lastLoginAt).toLocaleString() : "Never") },
    {
      header: "Actions",
      cell: (t) => (
        <div className="flex items-center gap-2">
          <Link href={`/admin/traders/${t._id}`} className="text-xs text-accent-a hover:underline">
            Certificates
          </Link>
          {t.status === "suspended" && (
            <Button size="sm" variant="secondary" onClick={() => reactivate(t._id)}>
              Reactivate
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-foreground">Traders</h1>
        <Input placeholder="Search by name or email..." value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-xs" />
      </div>
      <Card>
        {error && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load traders ({error}).
          </div>
        )}
        {loading ? (
          <SkeletonTable rows={6} />
        ) : (
          <>
            <DataTable columns={columns} rows={traders} emptyLabel="No traders found" />
            <Pager pagination={pagination} page={page} onPageChange={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}
