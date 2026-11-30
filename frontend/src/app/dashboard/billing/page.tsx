"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAccounts } from "@/hooks/useAccounts";
import { useFetch } from "@/hooks/useFetch";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge, statusTone } from "@/components/ui/Badge";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Payment } from "@/lib/types";
import { api, ApiError } from "@/lib/api";
import { EmptyAccountState } from "@/components/dashboard/EmptyAccountState";
import { PageLoadingSkeleton } from "@/components/ui/PageLoadingSkeleton";
import { toast } from "@/store/toastStore";
import { useAuthStore } from "@/store/authStore";
import { createCheckout, openRazorpayCheckout, PAYMENT_VERIFICATION_PENDING } from "@/lib/checkout";

const ADDONS = [
  { purpose: "reset_purchase", label: "Account Reset", description: "Restart this account from its initial balance." },
  { purpose: "loss_protection", label: "Loss Protection", description: "One time, during an evaluation: a breach restarts the phase at its starting balance instead of failing it." },
  { purpose: "fast_track", label: "Fast Track", description: "Reduce minimum trading days to 1." },
] as const;

interface Invoice {
  invoiceNumber: string;
  issuedAt: string;
  amount: number;
  currency: string;
  status: string;
  purpose: string;
  refundedAmount: number;
  billedTo: { fullName: string; email: string };
}

export default function BillingPage() {
  const router = useRouter();
  const { accounts, selectedAccount, loading, reload: reloadAccounts } = useAccounts();
  const { data: payments, error: paymentsError, reload: reloadPayments } = useFetch<Payment[]>("/payments/me");
  const user = useAuthStore((s) => s.user);
  const [pending, setPending] = useState<string | null>(null);
  // Guards against a double-click starting two concurrent purchases for the
  // same add-on before React re-renders the button's disabled state - see
  // the identical guard on the challenge-purchase checkout page.
  const pendingRef = useRef<string | null>(null);
  const [couponCode, setCouponCode] = useState("");
  const [couponPreview, setCouponPreview] = useState<{
    code: string;
    discountedAmount: number;
    originalAmount: number;
    discountType: "percent" | "fixed";
    discountValue: number;
  } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const [invoice, setInvoice] = useState<Invoice | null>(null);

  async function checkCoupon() {
    if (!couponCode.trim()) return;
    setCheckingCoupon(true);
    setCouponPreview(null);
    setCouponError(null);
    try {
      // The probe `amount` here only exists to make the API's shared
      // discountedAmount-for-an-amount contract happy - the coupon field is
      // shown once across three differently-priced add-ons, so there's no
      // real purchase amount to check against yet (the actual amount is
      // resolved server-side at checkout, per add-on). discountType/
      // discountValue are what the badge below actually renders from, since
      // those are true regardless of which add-on ends up being purchased.
      const result = await api.post<{ code: string; discountedAmount: number; originalAmount: number; discountType: "percent" | "fixed"; discountValue: number }>(
        "/payments/coupons/validate",
        { code: couponCode, amount: 1000 },
      );
      setCouponPreview(result);
      toast.success(`Coupon "${result.code}" applied`);
    } catch (err) {
      setCouponError(err instanceof ApiError ? err.message : "Invalid coupon code");
    } finally {
      setCheckingCoupon(false);
    }
  }

  async function buyAddon(purpose: (typeof ADDONS)[number]["purpose"]) {
    if (!selectedAccount || pendingRef.current) return;
    pendingRef.current = purpose;
    setPending(purpose);
    try {
      const result = await createCheckout({
        purpose,
        tradingAccountId: selectedAccount._id,
        couponCode: couponPreview ? couponPreview.code : undefined,
      });

      if (result.free) {
        toast.success("Purchase complete");
        reloadPayments();
        reloadAccounts();
        return;
      }

      await openRazorpayCheckout({
        orderId: result.orderId,
        keyId: result.keyId,
        amountInrPaise: result.amountInrPaise,
        name: user?.fullName ?? "",
        email: user?.email ?? "",
        description: result.description,
      });

      toast.success("Purchase complete");
      reloadPayments();
      reloadAccounts();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : undefined;
      if (message === "Payment cancelled") {
        // User closed the modal - nothing went wrong.
      } else if (message === PAYMENT_VERIFICATION_PENDING) {
        // Payment was captured by Razorpay; only our confirmation call
        // failed. The webhook fulfills it independently - this is not a
        // failure, and saying so would risk a well-meaning retry double-
        // charging the customer.
        toast.success("Payment received — confirming your order, this can take a moment");
        reloadPayments();
        router.push("/dashboard/billing?payment=processing");
      } else {
        toast.error("Failed to complete purchase", message);
      }
    } finally {
      pendingRef.current = null;
      setPending(null);
    }
  }

  async function viewInvoice(paymentId: string) {
    try {
      const result = await api.get<Invoice>(`/payments/${paymentId}/invoice`);
      setInvoice(result);
    } catch (err) {
      toast.error("Failed to load invoice", err instanceof ApiError ? err.message : undefined);
    }
  }

  if (loading) return <PageLoadingSkeleton withStats={false} />;

  const columns: Column<Payment>[] = [
    { header: "Date", cell: (p) => new Date(p.createdAt).toLocaleDateString() },
    { header: "Invoice", cell: (p) => <button className="text-accent-a hover:underline" onClick={() => viewInvoice(p._id)}>{p.invoiceNumber}</button> },
    { header: "Purpose", cell: (p) => <span className="capitalize">{p.purpose.replace(/_/g, " ")}</span> },
    { header: "Amount", cell: (p) => `${p.currency} ${p.amount.toLocaleString()}` },
    { header: "Status", cell: (p) => <Badge tone={statusTone(p.status)}>{p.status}</Badge> },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Billing</h1>

      {accounts.length === 0 ? (
        <EmptyAccountState />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Account Add-ons</CardTitle>
            <span className="text-xs text-muted-2">Applies to {selectedAccount?.accountNumber}</span>
          </CardHeader>

          <div className="mb-2 flex flex-wrap items-end gap-3">
            <div className="w-56">
              <Label htmlFor="coupon">Coupon Code</Label>
              <Input id="coupon" value={couponCode} onChange={(e) => setCouponCode(e.target.value)} placeholder="e.g. LAUNCH20" />
            </div>
            <Button size="sm" variant="secondary" onClick={checkCoupon} disabled={checkingCoupon || !couponCode.trim()}>
              {checkingCoupon ? "Checking..." : "Apply"}
            </Button>
            {couponPreview && (
              <Badge tone="success">
                {couponPreview.code} applied —{" "}
                {couponPreview.discountType === "percent" ? `${couponPreview.discountValue}% off` : `$${couponPreview.discountValue.toLocaleString()} off`}
              </Badge>
            )}
          </div>
          {couponError && <p className="mb-5 text-xs text-danger">{couponError}</p>}
          {!couponError && <div className="mb-5" />}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {ADDONS.map((addon) => (
              <div key={addon.purpose} className="rounded-[var(--radius)] border border-surface-border bg-surface-2 p-4">
                <p className="text-sm font-semibold text-foreground">{addon.label}</p>
                <p className="mt-1 text-xs text-muted">{addon.description}</p>
                <Button
                  size="sm"
                  variant="secondary"
                  className="mt-4 w-full"
                  disabled={pending === addon.purpose}
                  onClick={() => buyAddon(addon.purpose)}
                >
                  {pending === addon.purpose ? "Redirecting..." : "Purchase"}
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Payment History</CardTitle>
        </CardHeader>
        {paymentsError && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load payment history ({paymentsError}).
          </div>
        )}
        <DataTable columns={columns} rows={payments ?? []} emptyLabel="No payments yet" />
      </Card>

      <Modal open={!!invoice} onClose={() => setInvoice(null)} title="Invoice">
        {invoice && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted">Invoice Number</span>
              <span className="font-mono font-medium text-foreground">{invoice.invoiceNumber}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Issued</span>
              <span className="text-foreground">{new Date(invoice.issuedAt).toLocaleDateString()}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Billed To</span>
              <span className="text-foreground">{invoice.billedTo.fullName} ({invoice.billedTo.email})</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Purpose</span>
              <span className="capitalize text-foreground">{invoice.purpose.replace(/_/g, " ")}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Amount</span>
              <span className="font-semibold text-foreground">{invoice.currency} {invoice.amount.toLocaleString()}</span>
            </div>
            {invoice.refundedAmount > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-muted">Refunded</span>
                <span className="text-danger">{invoice.currency} {invoice.refundedAmount.toLocaleString()}</span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-muted">Status</span>
              <Badge tone={statusTone(invoice.status)}>{invoice.status}</Badge>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
