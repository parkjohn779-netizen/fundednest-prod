"use client";

import { useState } from "react";
import { useFetch } from "@/hooks/useFetch";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select } from "@/components/ui/Input";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";
import { sanitizeDecimal, sanitizeInteger } from "@/lib/numericInput";

interface Coupon {
  _id: string;
  code: string;
  discountType: "percent" | "fixed";
  discountValue: number;
  maxRedemptions?: number;
  redemptionCount: number;
  expiresAt?: string;
  isActive: boolean;
  createdAt: string;
}

export default function AdminCouponsPage() {
  const { data: coupons, loading, error, reload } = useFetch<Coupon[]>("/payments/admin/coupons");
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<"percent" | "fixed">("percent");
  const [discountValue, setDiscountValue] = useState("");
  const [maxRedemptions, setMaxRedemptions] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [creating, setCreating] = useState(false);

  async function createCoupon() {
    if (!code.trim() || !discountValue) return;
    setCreating(true);
    try {
      await api.post("/payments/admin/coupons", {
        code: code.trim(),
        discountType,
        discountValue: Number(discountValue),
        maxRedemptions: maxRedemptions ? Number(maxRedemptions) : undefined,
        // End of the selected day (UTC), not its start - a date-only input
        // bound straight to a Date reads as UTC midnight, which would make
        // a coupon advertised as "good through Aug 31" actually die at the
        // very start of Aug 31 instead of the end of it.
        expiresAt: expiresAt ? `${expiresAt}T23:59:59.999Z` : undefined,
      });
      toast.success(`Coupon "${code.trim().toUpperCase()}" created`);
      setCode("");
      setDiscountValue("");
      setMaxRedemptions("");
      setExpiresAt("");
      reload();
    } catch (err) {
      toast.error("Failed to create coupon", err instanceof ApiError ? err.message : undefined);
    } finally {
      setCreating(false);
    }
  }

  async function toggleActive(coupon: Coupon) {
    const result = await confirmAction({
      title: coupon.isActive ? `Deactivate "${coupon.code}"?` : `Reactivate "${coupon.code}"?`,
      confirmLabel: coupon.isActive ? "Deactivate" : "Reactivate",
      tone: coupon.isActive ? "danger" : "default",
    });
    if (!result.confirmed) return;

    try {
      await api.patch(`/payments/admin/coupons/${coupon._id}`, { isActive: !coupon.isActive });
      toast.success(coupon.isActive ? "Coupon deactivated" : "Coupon reactivated");
      reload();
    } catch (err) {
      toast.error("Failed to update coupon", err instanceof ApiError ? err.message : undefined);
    }
  }

  const columns: Column<Coupon>[] = [
    { header: "Code", cell: (c) => <span className="font-mono font-semibold text-foreground">{c.code}</span> },
    { header: "Discount", cell: (c) => (c.discountType === "percent" ? `${c.discountValue}%` : `$${c.discountValue.toLocaleString()}`) },
    { header: "Redemptions", cell: (c) => `${c.redemptionCount}${c.maxRedemptions ? ` / ${c.maxRedemptions}` : ""}` },
    { header: "Expires", cell: (c) => (c.expiresAt ? new Date(c.expiresAt).toLocaleDateString() : "Never") },
    { header: "Status", cell: (c) => <Badge tone={c.isActive ? "success" : "danger"}>{c.isActive ? "Active" : "Inactive"}</Badge> },
    {
      header: "Actions",
      cell: (c) => (
        <Button size="sm" variant="secondary" onClick={() => toggleActive(c)}>
          {c.isActive ? "Deactivate" : "Reactivate"}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Coupons</h1>

      <Card>
        <CardHeader>
          <CardTitle>Create A Coupon</CardTitle>
        </CardHeader>
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-40">
            <Label htmlFor="code">Code</Label>
            <Input id="code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="LAUNCH20" />
          </div>
          <div className="w-36">
            <Label htmlFor="discountType">Type</Label>
            <Select id="discountType" value={discountType} onChange={(e) => setDiscountType(e.target.value as "percent" | "fixed")}>
              <option value="percent">Percent</option>
              <option value="fixed">Fixed ($)</option>
            </Select>
          </div>
          <div className="w-28">
            <Label htmlFor="discountValue">Value</Label>
            <Input id="discountValue" type="text" inputMode="decimal" value={discountValue} onChange={(e) => setDiscountValue(sanitizeDecimal(e.target.value))} placeholder="20" />
          </div>
          <div className="w-36">
            <Label htmlFor="maxRedemptions">Max Uses (optional)</Label>
            <Input id="maxRedemptions" type="text" inputMode="numeric" value={maxRedemptions} onChange={(e) => setMaxRedemptions(sanitizeInteger(e.target.value))} placeholder="Unlimited" />
          </div>
          <div className="w-44">
            <Label htmlFor="expiresAt">Expires (optional)</Label>
            <Input id="expiresAt" type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
          </div>
          <Button onClick={createCoupon} disabled={creating || !code.trim() || !discountValue}>
            {creating ? "Creating..." : "Create"}
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>All Coupons</CardTitle>
        </CardHeader>
        {error && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load coupons ({error}).
          </div>
        )}
        {loading ? <SkeletonTable rows={4} /> : <DataTable columns={columns} rows={coupons ?? []} emptyLabel="No coupons yet" />}
      </Card>
    </div>
  );
}
