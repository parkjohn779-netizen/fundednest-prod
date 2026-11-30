"use client";

import { useState } from "react";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Label } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { PageLoadingSkeleton } from "@/components/ui/PageLoadingSkeleton";
import { useFetch } from "@/hooks/useFetch";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";

interface KycStatus {
  status: "none" | "pending" | "approved" | "rejected";
  reviewNote?: string;
  submittedAt?: string;
}

const STATUS: Record<KycStatus["status"], { tone: "neutral" | "warning" | "success" | "danger"; label: string; text: string }> = {
  none: { tone: "neutral", label: "Not started", text: "Upload your documents to verify your identity. This is required before your first payout." },
  pending: { tone: "warning", label: "Under review", text: "We're reviewing your documents, usually within one working day. We'll email you when it's done." },
  approved: { tone: "success", label: "Verified", text: "Your identity is verified. Nothing more is needed." },
  rejected: { tone: "danger", label: "Not accepted", text: "We couldn't accept your documents. Please check the note below and upload them again." },
};

const ACCEPT = "image/jpeg,image/png,application/pdf";

export default function VerificationPage() {
  const { data, loading, error, reload } = useFetch<KycStatus>("/kyc/me");
  const [identity, setIdentity] = useState<File | null>(null);
  const [address, setAddress] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!identity || !address) return;
    const form = new FormData();
    form.append("identity", identity);
    form.append("address", address);
    setSubmitting(true);
    try {
      await api.upload("/kyc", form);
      toast.success("Documents submitted");
      reload();
    } catch (err) {
      toast.error("Couldn't submit your documents", err instanceof ApiError ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <PageLoadingSkeleton />;
  const status = data?.status ?? "none";
  const canSubmit = status === "none" || status === "rejected";

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Identity Verification</h1>

      <Card>
        <CardHeader>
          <CardTitle>Status</CardTitle>
          <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>
        </CardHeader>
        {error && <p className="text-sm text-danger">Couldn&apos;t load your status ({error}).</p>}
        <p className="text-sm text-muted">{STATUS[status].text}</p>
        {status === "rejected" && data?.reviewNote && <p className="mt-2 text-sm text-foreground">Note from our team: {data.reviewNote}</p>}
      </Card>

      {canSubmit && (
        <Card>
          <CardHeader>
            <CardTitle>Upload documents</CardTitle>
          </CardHeader>
          <form onSubmit={submit} className="space-y-4">
            <div>
              <Label htmlFor="identity">Identity document (passport, national ID or driving licence)</Label>
              <input id="identity" type="file" accept={ACCEPT} onChange={(e) => setIdentity(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm text-muted" />
            </div>
            <div>
              <Label htmlFor="address">Proof of address (utility bill or bank statement from the last 3 months)</Label>
              <input id="address" type="file" accept={ACCEPT} onChange={(e) => setAddress(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm text-muted" />
            </div>
            <p className="text-xs text-muted-2">JPEG, PNG or PDF, up to 8 MB each. Make sure every corner and all text is readable.</p>
            <Button type="submit" disabled={!identity || !address || submitting}>
              {submitting ? "Submitting…" : "Submit for review"}
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
