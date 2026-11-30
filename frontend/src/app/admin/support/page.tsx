"use client";

import { useState } from "react";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { Pager } from "@/components/ui/Pager";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { cn } from "@/lib/cn";

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "open", label: "Awaiting Support" },
  { value: "answered", label: "Replied" },
  { value: "resolved", label: "Resolved" },
] as const;

interface TicketMessage {
  authorRole: "trader" | "staff";
  body: string;
  createdAt: string;
}

interface AdminTicket {
  _id: string;
  userId: { _id: string; fullName: string; email: string } | null;
  tradingAccountId: { _id: string; accountNumber: string } | null;
  category: string;
  subject: string;
  status: "open" | "answered" | "resolved";
  messages: TicketMessage[];
  createdAt: string;
  updatedAt: string;
}

function statusTone(status: AdminTicket["status"]): "danger" | "success" | "neutral" {
  if (status === "open") return "danger";
  if (status === "answered") return "success";
  return "neutral";
}

export default function AdminSupportPage() {
  const [statusFilter, setStatusFilter] = useState<string>("open");
  const { items: tickets, pagination, page, setPage, reload } = usePaginatedFetch<AdminTicket>(
    `/support/admin${statusFilter ? `?status=${statusFilter}` : ""}`,
  );

  const [openTicket, setOpenTicket] = useState<AdminTicket | null>(null);
  const [reply, setReply] = useState("");
  const [replying, setReplying] = useState(false);

  async function sendReply() {
    if (!openTicket || reply.trim().length === 0) return;
    setReplying(true);
    try {
      await api.post(`/support/${openTicket._id}/reply`, { message: reply.trim() });
      // Re-fetch with populated user/account fields (the reply response is unpopulated).
      const refreshed = await api.get<AdminTicket>(`/support/${openTicket._id}`);
      setOpenTicket(refreshed);
      setReply("");
      reload();
      toast.success("Reply sent", "The trader has been notified by email");
    } catch (err) {
      toast.error("Failed to send reply", err instanceof ApiError ? err.message : undefined);
    } finally {
      setReplying(false);
    }
  }

  async function resolveTicket() {
    if (!openTicket) return;
    try {
      await api.post(`/support/${openTicket._id}/resolve`);
      const refreshed = await api.get<AdminTicket>(`/support/${openTicket._id}`);
      setOpenTicket(refreshed);
      reload();
      toast.success("Ticket resolved");
    } catch (err) {
      toast.error("Failed to resolve", err instanceof ApiError ? err.message : undefined);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Support Tickets</h1>

      <Card>
        <CardHeader>
          <CardTitle>Tickets</CardTitle>
          <div className="flex gap-2">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.value}
                onClick={() => {
                  setStatusFilter(f.value);
                  setOpenTicket(null);
                }}
                className={cn(
                  "rounded-[var(--radius)] border px-3 py-1.5 text-xs font-medium",
                  statusFilter === f.value
                    ? "border-accent-a text-accent-a"
                    : "border-surface-border text-muted hover:text-foreground",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </CardHeader>
        {tickets.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">No tickets in this view.</p>
        ) : (
          <div className="divide-y divide-surface-border">
            {tickets.map((t) => (
              <button
                key={t._id}
                onClick={() => setOpenTicket(openTicket?._id === t._id ? null : t)}
                className="flex w-full items-center justify-between gap-3 py-3 text-left hover:bg-surface-2/50"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{t.subject}</p>
                  <p className="text-xs text-muted-2">
                    {t.userId?.fullName ?? "—"} ({t.userId?.email ?? "—"})
                    {t.tradingAccountId ? ` · ${t.tradingAccountId.accountNumber}` : ""} ·{" "}
                    <span className="capitalize">{t.category.replace(/_/g, " ")}</span> · updated {new Date(t.updatedAt).toLocaleString()}
                  </p>
                </div>
                <Badge tone={statusTone(t.status)}>{t.status}</Badge>
              </button>
            ))}
          </div>
        )}
        <Pager pagination={pagination} page={page} onPageChange={setPage} />
      </Card>

      {openTicket && (
        <Card>
          <CardHeader>
            <CardTitle>{openTicket.subject}</CardTitle>
            <div className="flex items-center gap-2">
              <Badge tone={statusTone(openTicket.status)}>{openTicket.status}</Badge>
              {openTicket.status !== "resolved" && (
                <Button size="sm" variant="secondary" onClick={resolveTicket}>
                  Resolve
                </Button>
              )}
            </div>
          </CardHeader>
          <div className="space-y-3">
            {openTicket.messages.map((m, i) => (
              <div
                key={i}
                className={cn(
                  "rounded-[var(--radius)] px-3.5 py-2.5 text-sm text-foreground",
                  m.authorRole === "staff" ? "border border-accent-a/20 bg-accent-a/5" : "border border-surface-border bg-surface-2",
                )}
              >
                <p className="mb-1 text-[10px] font-semibold uppercase text-muted-2">
                  {m.authorRole === "staff" ? "Support" : openTicket.userId?.fullName ?? "Trader"} ·{" "}
                  {new Date(m.createdAt).toLocaleString()}
                </p>
                <p className="whitespace-pre-wrap">{m.body}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex gap-2">
            <Textarea rows={2} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write a reply..." className="flex-1" />
            <Button onClick={sendReply} disabled={replying || reply.trim().length === 0}>
              {replying ? "Sending..." : "Send"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
