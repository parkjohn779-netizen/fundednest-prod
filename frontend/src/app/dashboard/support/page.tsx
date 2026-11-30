"use client";

import { useState } from "react";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { useAccounts } from "@/hooks/useAccounts";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Input";
import { Pager } from "@/components/ui/Pager";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { cn } from "@/lib/cn";

const CATEGORIES = [
  { value: "account_billing", label: "Account & Billing" },
  { value: "trading_platform", label: "Trading Platform" },
  { value: "payouts", label: "Payouts" },
  { value: "rules", label: "Rules & Evaluation" },
  { value: "technical", label: "Technical Issue" },
  { value: "other", label: "Other" },
] as const;

interface TicketMessage {
  authorRole: "trader" | "staff";
  body: string;
  createdAt: string;
}

interface Ticket {
  _id: string;
  category: string;
  subject: string;
  status: "open" | "answered" | "resolved";
  messages: TicketMessage[];
  createdAt: string;
  updatedAt: string;
}

function statusTone(status: Ticket["status"]): "warning" | "success" | "neutral" {
  if (status === "open") return "warning";
  if (status === "answered") return "success";
  return "neutral";
}

function statusLabel(status: Ticket["status"]): string {
  if (status === "open") return "awaiting support";
  if (status === "answered") return "replied";
  return "resolved";
}

export default function DashboardSupportPage() {
  const { items: tickets, pagination, page, setPage, reload } = usePaginatedFetch<Ticket>("/support/me");
  const { accounts, selectedAccount } = useAccounts();

  const [showNew, setShowNew] = useState(false);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]["value"]>("account_billing");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [accountId, setAccountId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [openTicket, setOpenTicket] = useState<Ticket | null>(null);
  const [reply, setReply] = useState("");
  const [replying, setReplying] = useState(false);

  async function createTicket() {
    setError(null);
    if (subject.trim().length < 3) return setError("Enter a subject (at least 3 characters)");
    if (message.trim().length < 10) return setError("Describe the issue in at least 10 characters");

    setSubmitting(true);
    try {
      await api.post("/support", {
        category,
        subject: subject.trim(),
        message: message.trim(),
        ...(accountId ? { tradingAccountId: accountId } : {}),
      });
      toast.success("Ticket created", "Our team will get back to you within 24 hours");
      setShowNew(false);
      setSubject("");
      setMessage("");
      setAccountId("");
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create ticket");
    } finally {
      setSubmitting(false);
    }
  }

  async function sendReply() {
    if (!openTicket || reply.trim().length === 0) return;
    setReplying(true);
    try {
      const updated = await api.post<Ticket>(`/support/${openTicket._id}/reply`, { message: reply.trim() });
      setOpenTicket(updated);
      setReply("");
      reload();
    } catch (err) {
      toast.error("Failed to send reply", err instanceof ApiError ? err.message : undefined);
    } finally {
      setReplying(false);
    }
  }

  async function resolveTicket() {
    if (!openTicket) return;
    try {
      const updated = await api.post<Ticket>(`/support/${openTicket._id}/resolve`);
      setOpenTicket(updated);
      reload();
      toast.success("Ticket resolved");
    } catch (err) {
      toast.error("Failed to resolve ticket", err instanceof ApiError ? err.message : undefined);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-foreground">Support</h1>
        <Button onClick={() => setShowNew((v) => !v)}>{showNew ? "Cancel" : "New Ticket"}</Button>
      </div>

      {showNew && (
        <Card>
          <CardHeader>
            <CardTitle>New Support Ticket</CardTitle>
          </CardHeader>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="ticketCategory">Category</Label>
              <Select id="ticketCategory" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="ticketAccount">Related Account (optional)</Label>
              <Select id="ticketAccount" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">None</option>
                {accounts.map((a) => (
                  <option key={a._id} value={a._id}>
                    {a.accountNumber}
                    {selectedAccount?._id === a._id ? " (current)" : ""}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="mt-4">
            <Label htmlFor="ticketSubject">Subject</Label>
            <Input id="ticketSubject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Short summary of the issue" />
          </div>
          <div className="mt-4">
            <Label htmlFor="ticketMessage">Message</Label>
            <Textarea
              id="ticketMessage"
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe what happened, what you expected, and any account or trade details that help us reproduce it."
            />
          </div>
          {error && <p className="mt-3 text-sm text-danger">{error}</p>}
          <Button className="mt-4" onClick={createTicket} disabled={submitting}>
            {submitting ? "Creating..." : "Create Ticket"}
          </Button>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Your Tickets</CardTitle>
        </CardHeader>
        {tickets.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">
            No tickets yet. Open one with the button above — our team replies within 24 hours, 7 days a week.
          </p>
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
                    {CATEGORIES.find((c) => c.value === t.category)?.label ?? t.category} · updated{" "}
                    {new Date(t.updatedAt).toLocaleString()}
                  </p>
                </div>
                <Badge tone={statusTone(t.status)}>{statusLabel(t.status)}</Badge>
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
              <Badge tone={statusTone(openTicket.status)}>{statusLabel(openTicket.status)}</Badge>
              {openTicket.status !== "resolved" && (
                <Button size="sm" variant="secondary" onClick={resolveTicket}>
                  Mark Resolved
                </Button>
              )}
            </div>
          </CardHeader>
          <div className="space-y-3">
            {openTicket.messages.map((m, i) => (
              <div
                key={i}
                className={cn(
                  "rounded-[var(--radius)] px-3.5 py-2.5 text-sm",
                  m.authorRole === "staff"
                    ? "border border-accent-a/20 bg-accent-a/5 text-foreground"
                    : "border border-surface-border bg-surface-2 text-foreground",
                )}
              >
                <p className="mb-1 text-[10px] font-semibold uppercase text-muted-2">
                  {m.authorRole === "staff" ? "FundedNest Support" : "You"} · {new Date(m.createdAt).toLocaleString()}
                </p>
                <p className="whitespace-pre-wrap">{m.body}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex gap-2">
            <Textarea
              rows={2}
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder={openTicket.status === "resolved" ? "Reply to reopen this ticket..." : "Write a reply..."}
              className="flex-1"
            />
            <Button onClick={sendReply} disabled={replying || reply.trim().length === 0}>
              {replying ? "Sending..." : "Send"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
