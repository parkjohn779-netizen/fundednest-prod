"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Award, CircleCheck, CircleAlert } from "lucide-react";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CenteredSpinner } from "@/components/ui/CenteredSpinner";
import { useFetch } from "@/hooks/useFetch";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";

interface AdminAccountSummary {
  accountId: string;
  accountNumber: string;
  challengeType: string;
  accountSize: number;
  phase: string;
  status: string;
}

interface ExpectedPhaseClearance {
  accountId: string;
  accountNumber: string;
  phaseLabel: "Phase 1 Clearance" | "Phase 2 Clearance";
  issued: boolean;
}

interface ExpectedFundedCert {
  accountId: string;
  accountNumber: string;
  issued: boolean;
}

interface ExpectedPayoutCert {
  payoutId: string;
  accountId: string;
  amount: number;
  paidAt: string;
  issued: boolean;
}

interface CertificatesForUser {
  accounts: AdminAccountSummary[];
  expectedPhaseClearances: ExpectedPhaseClearance[];
  expectedFundedCerts: ExpectedFundedCert[];
  expectedPayoutCerts: ExpectedPayoutCert[];
}

function accountLabel(accounts: AdminAccountSummary[], accountId: string): string {
  const account = accounts.find((a) => a.accountId === accountId);
  return account ? `${account.accountNumber} (${account.challengeType.replace("_", " ")}, $${account.accountSize.toLocaleString()})` : accountId;
}

function IssueRow({ label, accountLabel: acctLabel, issued, onIssue }: { label: string; accountLabel: string; issued: boolean; onIssue: () => Promise<void> }) {
  const [issuing, setIssuing] = useState(false);

  async function handleIssue() {
    setIssuing(true);
    try {
      await onIssue();
      toast.success(`${label} issued`);
    } catch (err) {
      toast.error(`Failed to issue ${label}`, err instanceof ApiError ? err.message : undefined);
    } finally {
      setIssuing(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-surface-border/60 py-3 last:border-0">
      <div className="flex items-center gap-3">
        {issued ? <CircleCheck size={18} className="shrink-0 text-success" /> : <CircleAlert size={18} className="shrink-0 text-warning" />}
        <div>
          <p className="text-sm font-medium text-foreground">{label}</p>
          <p className="text-xs text-muted-2">{acctLabel}</p>
        </div>
      </div>
      {issued ? (
        <Badge tone="success">Issued</Badge>
      ) : (
        <Button size="sm" variant="secondary" onClick={handleIssue} disabled={issuing}>
          {issuing ? "Issuing..." : "Issue certificate"}
        </Button>
      )}
    </div>
  );
}

export default function TraderCertificatesPage() {
  const params = useParams();
  const userId = params.id as string;

  const { data, loading, error, reload } = useFetch<CertificatesForUser>(`/certificates/admin/user/${userId}`);

  if (loading) return <CenteredSpinner className="flex h-[60vh] items-center justify-center" />;
  if (error || !data) {
    return (
      <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
        Couldn&apos;t load this trader&apos;s certificates ({error ?? "no data"}).
      </div>
    );
  }

  const missingCount =
    data.expectedPhaseClearances.filter((c) => !c.issued).length +
    data.expectedFundedCerts.filter((c) => !c.issued).length +
    data.expectedPayoutCerts.filter((c) => !c.issued).length;

  return (
    <div className="space-y-6">
      <Link href="/admin/traders" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} />
        Back to Traders
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground">
          <Award size={22} className="text-accent-a" />
          Certificates
        </h1>
        {missingCount > 0 ? (
          <Badge tone="warning">{missingCount} missing</Badge>
        ) : (
          <Badge tone="success">All up to date</Badge>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Accounts</CardTitle>
        </CardHeader>
        {data.accounts.length === 0 ? (
          <p className="text-sm text-muted-2">This trader has no accounts yet.</p>
        ) : (
          <div className="space-y-2">
            {data.accounts.map((a) => (
              <div key={a.accountId} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius)] border border-surface-border/60 px-3 py-2">
                <span className="font-mono text-sm text-foreground">{a.accountNumber}</span>
                <span className="text-xs capitalize text-muted-2">{a.challengeType.replace("_", " ")}</span>
                <span className="text-xs text-muted-2">${a.accountSize.toLocaleString()}</span>
                <Badge tone={statusTone(a.phase)}>{a.phase.replace("_", " ")}</Badge>
                <Badge tone={statusTone(a.status)}>{a.status}</Badge>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Phase Clearance Certificates</CardTitle>
        </CardHeader>
        {data.expectedPhaseClearances.length === 0 ? (
          <p className="text-sm text-muted-2">No phase clearances to certify yet.</p>
        ) : (
          <div>
            {data.expectedPhaseClearances.map((c) => (
              <IssueRow
                key={`${c.accountId}-${c.phaseLabel}`}
                label={c.phaseLabel}
                accountLabel={accountLabel(data.accounts, c.accountId)}
                issued={c.issued}
                onIssue={async () => {
                  await api.post(`/certificates/admin/accounts/${c.accountId}/issue-phase-clearance`, { phaseLabel: c.phaseLabel });
                  reload();
                }}
              />
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Funded Certificates</CardTitle>
        </CardHeader>
        {data.expectedFundedCerts.length === 0 ? (
          <p className="text-sm text-muted-2">No funded accounts yet.</p>
        ) : (
          <div>
            {data.expectedFundedCerts.map((c) => (
              <IssueRow
                key={c.accountId}
                label="Funded Certificate"
                accountLabel={accountLabel(data.accounts, c.accountId)}
                issued={c.issued}
                onIssue={async () => {
                  await api.post(`/certificates/admin/accounts/${c.accountId}/issue-funded`, {});
                  reload();
                }}
              />
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Payout Certificates</CardTitle>
        </CardHeader>
        {data.expectedPayoutCerts.length === 0 ? (
          <p className="text-sm text-muted-2">No paid payouts yet.</p>
        ) : (
          <div>
            {data.expectedPayoutCerts.map((c) => (
              <IssueRow
                key={c.payoutId}
                label={`Payout — $${c.amount.toLocaleString()}`}
                accountLabel={accountLabel(data.accounts, c.accountId)}
                issued={c.issued}
                onIssue={async () => {
                  await api.post(`/certificates/admin/payouts/${c.payoutId}/issue`, {});
                  reload();
                }}
              />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
