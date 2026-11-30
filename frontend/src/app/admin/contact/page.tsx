"use client";

import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Pager } from "@/components/ui/Pager";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { ContactMessage } from "@/lib/types";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";

export default function AdminContactPage() {
  const { items: messages, pagination, page, setPage, loading, error, reload } = usePaginatedFetch<ContactMessage>("/contact");

  async function markRead(id: string) {
    try {
      await api.patch(`/contact/${id}/read`);
      reload();
    } catch (err) {
      toast.error("Failed to mark message read", err instanceof ApiError ? err.message : undefined);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Contact Messages</h1>

      <Card>
        {error && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load messages ({error}).
          </div>
        )}
        {loading ? (
          <SkeletonTable rows={4} />
        ) : messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-2">No messages yet</p>
        ) : (
          <div className="divide-y divide-surface-border">
            {messages.map((m) => (
              <div key={m._id} className="flex items-start justify-between gap-4 py-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">{m.subject}</p>
                    {!m.isRead && <Badge tone="accent">New</Badge>}
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {m.name} &lt;{m.email}&gt;
                  </p>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-muted">{m.message}</p>
                  <p className="mt-2 text-[10px] text-muted-2">{new Date(m.createdAt).toLocaleString()}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button size="sm" variant="secondary" onClick={() => (window.location.href = `mailto:${m.email}?subject=${encodeURIComponent(`Re: ${m.subject}`)}`)}>
                    Reply
                  </Button>
                  {!m.isRead && (
                    <Button size="sm" variant="secondary" onClick={() => markRead(m._id)}>
                      Mark Read
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        <Pager pagination={pagination} page={page} onPageChange={setPage} />
      </Card>
    </div>
  );
}
