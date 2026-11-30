"use client";

import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Pager } from "@/components/ui/Pager";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { Notification } from "@/lib/types";

export default function AdminNotificationsPage() {
  const {
    items: notifications,
    pagination,
    page,
    setPage,
    loading,
    error,
  } = usePaginatedFetch<Notification>("/notifications", 20);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Notifications</h1>
      <Card>
        {error && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load notifications ({error}).
          </div>
        )}
        {loading ? (
          <SkeletonTable rows={5} />
        ) : notifications.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-2">No notifications yet</p>
        ) : (
          <div className="divide-y divide-surface-border">
            {notifications.map((n) => (
              <div key={n._id} className="flex items-start justify-between gap-4 py-3">
                <div>
                  <p className="text-sm font-medium text-foreground">{n.title}</p>
                  <p className="text-xs text-muted">{n.message}</p>
                  <p className="mt-1 text-[10px] text-muted-2">{new Date(n.createdAt).toLocaleString()}</p>
                </div>
                <Badge tone={n.category.includes("fraud") || n.category.includes("risk") ? "danger" : "accent"}>
                  {n.category.replace(/_/g, " ")}
                </Badge>
              </div>
            ))}
          </div>
        )}
        <Pager pagination={pagination} page={page} onPageChange={setPage} />
      </Card>
    </div>
  );
}
