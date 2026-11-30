"use client";

import { useFetch } from "@/hooks/useFetch";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";

interface PayoutCertificate {
  _id: string;
  certId: string;
  traderName: string;
  country: string;
  accountSize: number;
  payoutAmount: number;
  currency: string;
  payoutDate: string;
  profitSplit: number;
  publiclyListed: boolean;
  listedAt: string | null;
  listedBy: { fullName?: string; email?: string } | null;
  consentReference: string | null;
}

export function PayoutShowcasePanel() {
  const { data, loading, error, reload } = useFetch<PayoutCertificate[]>("/certificates/admin/payout-certificates");

  async function publish(cert: PayoutCertificate) {
    const result = await confirmAction({
      title: `Publish ${cert.traderName}'s payout publicly?`,
      description:
        `This puts their real name, country, account size and $${cert.payoutAmount.toLocaleString()} payout on the public ` +
        `/payouts page, permanently verifiable by anyone with the certificate ID. Only do this with the trader's consent.`,
      confirmLabel: "Publish",
      requireReason: true,
      reasonLabel: "Consent reference (support ticket, signed form, or email thread)",
    });
    if (!result.confirmed) return;

    try {
      await api.patch(`/certificates/admin/payout-certificates/${cert.certId}/listing`, {
        publiclyListed: true,
        consentReference: result.reason,
      });
      toast.success(`${cert.traderName}'s payout is now on the public page`);
      reload();
    } catch (err) {
      toast.error("Couldn't publish certificate", err instanceof ApiError ? err.message : undefined);
    }
  }

  async function withdraw(cert: PayoutCertificate) {
    const result = await confirmAction({
      title: `Remove ${cert.traderName}'s payout from the public page?`,
      description: "The certificate stays valid and verifiable by ID — it just stops being listed publicly.",
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!result.confirmed) return;

    try {
      await api.patch(`/certificates/admin/payout-certificates/${cert.certId}/listing`, { publiclyListed: false });
      toast.success("Removed from the public page");
      reload();
    } catch (err) {
      toast.error("Couldn't update certificate", err instanceof ApiError ? err.message : undefined);
    }
  }

  const certificates = data ?? [];
  const published = certificates.filter((c) => c.publiclyListed).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Public payout showcase</CardTitle>
      </CardHeader>

      <p className="mb-4 text-sm text-muted">
        Every real payout gets a certificate automatically when you mark it paid, but it stays private until you publish
        it here — a trader being emailed their own certificate isn&apos;t consent to put their name on the marketing
        site. {published} of {certificates.length} published.
      </p>

      {error && (
        <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
          Couldn&apos;t load payout certificates ({error}).
        </div>
      )}

      {loading ? (
        <SkeletonTable rows={3} />
      ) : certificates.length === 0 ? (
        <div className="rounded-[var(--radius)] border border-surface-border bg-surface-2 px-4 py-6 text-center">
          <p className="text-sm font-medium text-foreground">No payout certificates yet</p>
          <p className="mt-1 text-sm text-muted">
            One is issued automatically the moment you mark a payout as paid.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-surface-border text-left text-xs uppercase text-muted">
                <th className="py-2 pr-4">Certificate</th>
                <th className="py-2 pr-4">Trader</th>
                <th className="py-2 pr-4">Amount</th>
                <th className="py-2 pr-4">Paid</th>
                <th className="py-2 pr-4">Public</th>
                <th className="py-2 pr-4">Consent</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {certificates.map((c) => (
                <tr key={c.certId} className="border-b border-surface-border/50">
                  <td className="py-2 pr-4 font-mono text-xs text-muted">{c.certId}</td>
                  <td className="py-2 pr-4">
                    <p className="font-medium text-foreground">{c.traderName}</p>
                    <p className="text-xs text-muted">
                      {c.country} · ${c.accountSize.toLocaleString()} account
                    </p>
                  </td>
                  <td className="py-2 pr-4 font-medium text-foreground">
                    ${c.payoutAmount.toLocaleString()} {c.currency}
                  </td>
                  <td className="py-2 pr-4 text-muted">{new Date(c.payoutDate).toLocaleDateString()}</td>
                  <td className="py-2 pr-4">
                    <Badge tone={c.publiclyListed ? "success" : "neutral"}>
                      {c.publiclyListed ? "listed" : "private"}
                    </Badge>
                  </td>
                  <td className="py-2 pr-4">
                    {c.consentReference ? (
                      <div className="max-w-[200px]">
                        <p className="break-words text-xs text-muted">{c.consentReference}</p>
                        {c.listedBy?.fullName && (
                          <p className="text-[11px] text-muted/70">by {c.listedBy.fullName}</p>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </td>
                  <td className="py-2">
                    {c.publiclyListed ? (
                      <Button size="sm" variant="secondary" onClick={() => withdraw(c)}>
                        Remove
                      </Button>
                    ) : (
                      <Button size="sm" onClick={() => publish(c)}>
                        Publish
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
