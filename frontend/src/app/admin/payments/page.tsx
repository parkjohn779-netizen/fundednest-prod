"use client";

import { useState } from "react";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { Card } from "@/components/ui/Card";
import { Badge, statusTone } from "@/components/ui/Badge";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Pager } from "@/components/ui/Pager";
import { Button } from "@/components/ui/Button";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";

interface AdminPayment {
  _id: string;
  userId: { fullName: string; email: string };
  purpose: string;
  amount: number;
  currency: string;
  status: string;
  refundedAmount: number;
  invoiceNumber: string;
  createdAt: string;
}

export default function AdminPaymentsPage() {
  const { items: payments, pagination, page, setPage, loading, error, reload } = usePaginatedFetch<AdminPayment>("/payments/admin/all");
  const [refundingId, setRefundingId] = useState<string | null>(null);

  async function refund(payment: AdminPayment) {
    const refundable = payment.amount - payment.refundedAmount;
    const result = await confirmAction({
      title: `Refund ${payment.currency} ${refundable.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}?`,
      confirmLabel: "Refund",
      tone: "danger",
      requireReason: true,
      reasonLabel: "Reason",
      description: `Refunds the remaining balance for ${payment.invoiceNumber}${payment.refundedAmount > 0 ? ` (${payment.currency} ${payment.refundedAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} already refunded)` : ""}.`,
    });
    if (!result.confirmed) return;

    setRefundingId(payment._id);
    try {
      // Explicitly send the remaining refundable amount - omitting it asks
      // the gateway to refund the full *original* amount every time, which
      // Razorpay correctly rejects for a payment that's already been
      // partially refunded (there's less than that left to refund).
      await api.post(`/payments/${payment._id}/refund`, { amount: refundable, reason: result.reason });
      toast.success("Payment refunded");
      reload();
    } catch (err) {
      toast.error("Failed to refund", err instanceof ApiError ? err.message : undefined);
    } finally {
      setRefundingId(null);
    }
  }

  const columns: Column<AdminPayment>[] = [
    { header: "Date", cell: (p) => new Date(p.createdAt).toLocaleDateString() },
    { header: "Trader", cell: (p) => p.userId?.fullName ?? "—" },
    { header: "Invoice", cell: (p) => p.invoiceNumber },
    { header: "Purpose", cell: (p) => <span className="capitalize">{p.purpose.replace(/_/g, " ")}</span> },
    {
      header: "Amount",
      cell: (p) => `${p.currency} ${p.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    },
    {
      header: "Refunded",
      cell: (p) =>
        p.refundedAmount > 0
          ? `${p.currency} ${p.refundedAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : "—",
    },
    { header: "Status", cell: (p) => <Badge tone={statusTone(p.status)}>{p.status.replace(/_/g, " ")}</Badge> },
    {
      header: "Actions",
      cell: (p) =>
        (p.status === "succeeded" || p.status === "partially_refunded") && (
          <Button size="sm" variant="danger" onClick={() => refund(p)} disabled={refundingId === p._id}>
            {refundingId === p._id ? "Refunding..." : "Refund"}
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Payments</h1>
      <Card>
        {error && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load payments ({error}).
          </div>
        )}
        {loading ? (
          <SkeletonTable rows={6} columns={7} />
        ) : (
          <>
            <DataTable columns={columns} rows={payments} emptyLabel="No payments yet" />
            <Pager pagination={pagination} page={page} onPageChange={setPage} />
          </>
        )}
      </Card>
    </div>
  );
}
