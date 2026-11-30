import { Container } from "@/components/ui/Container";
import { Card } from "@/components/ui/Card";
import { API_URL } from "@/lib/config";
import { JsonLd } from "@/components/site/JsonLd";
import { breadcrumbJsonLd } from "@/lib/breadcrumbJsonLd";
import { Award, ShieldCheck, ShieldX, MapPin } from "lucide-react";
import type { Metadata } from "next";
import { usd } from "@/lib/format";

interface VerifyResult {
  valid: boolean;
  type?: "funded_trader" | "payout" | "phase_clearance";
  certId?: string;
  // funded_trader fields
  traderDisplayName?: string;
  challengeType?: string;
  issuedAt?: string;
  // payout fields
  traderName?: string;
  country?: string;
  payoutAmount?: number;
  currency?: string;
  payoutDate?: string;
  paymentMethod?: string;
  status?: string;
  // phase_clearance fields
  phaseLabel?: string;
  profitTargetPercent?: number;
  dailyLossPercent?: number;
  clearedAt?: string;
  // shared
  accountSize?: number;
  profitSplit?: number;
}

async function fetchCertificate(certId: string): Promise<VerifyResult> {
  // Always hits FundedNest' own server at request time, never cached -
  // the entire point of this page is that trust lives here, not in a
  // client-rendered or statically-cached artifact a verifier can't check.
  const res = await fetch(`${API_URL}/certificates/verify/${encodeURIComponent(certId)}`, { cache: "no-store" });
  // A non-OK response (500, or a non-JSON error page) previously threw out
  // of res.json() unconditionally, falling through to the generic site-wide
  // error boundary instead of this page's own, more useful "Certificate Not
  // Found" state - which already exists for the `valid: false` case below.
  if (!res.ok) return { valid: false };
  return res.json();
}

const CHALLENGE_TYPE_LABELS: Record<string, string> = {
  one_step: "One-Step Evaluation",
  two_step: "Two-Step Evaluation",
  instant_funding: "Instant Funding",
};

export async function generateMetadata({ params }: { params: Promise<{ certId: string }> }): Promise<Metadata> {
  const { certId } = await params;
  return {
    title: `Verify Certificate ${certId} — FundedNest`,
    description: "Verify the authenticity of a FundedNest certificate.",
    robots: { index: false, follow: false },
  };
}

export default async function VerifyCertificatePage({ params }: { params: Promise<{ certId: string }> }) {
  const { certId } = await params;
  const result = await fetchCertificate(certId);
  const breadcrumb = breadcrumbJsonLd([{ name: `Verify Certificate ${certId}`, path: `/verify/${certId}` }]);

  if (result.valid && result.type === "payout") {
    return (
      <div className="py-20">
        <JsonLd data={breadcrumb} />
        <Container className="max-w-lg">
          <div className="panel relative overflow-hidden rounded-[var(--radius)] p-8 pt-10 text-center sm:p-10 sm:pt-12">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent-b text-background">
              <Award size={26} strokeWidth={2.25} />
            </span>
            <p className="mt-5 text-xs font-semibold uppercase tracking-[0.3em] text-success">Verified Payout Certificate</p>
            <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{result.certId}</h1>

            <div className="mt-6">
              <h2 className="font-display text-xl font-bold text-foreground">{result.traderName}</h2>
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-2">
                <MapPin size={11} />
                {result.country}
              </p>
            </div>

            <p className="text-accent-a mt-6 font-display text-5xl font-bold tabular-nums">
              {result.payoutAmount?.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              <span className="ml-2 align-top text-lg font-semibold text-muted-2">{result.currency}</span>
            </p>
            <p className="mt-2 text-sm text-muted">paid out and independently verifiable against FundedNest&apos; own server.</p>

            <div className="mx-auto mt-8 grid max-w-sm grid-cols-2 gap-5 border-t border-surface-border pt-6 text-left">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-2">Account Size</p>
                <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">{result.accountSize === undefined ? "—" : usd(result.accountSize)}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-2">Profit Split</p>
                <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">{result.profitSplit}%</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-2">Paid Via</p>
                <p className="mt-1 text-sm font-semibold text-foreground">{result.paymentMethod}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-2">Payout Date</p>
                <p className="mt-1 text-sm font-semibold text-foreground">
                  {result.payoutDate ? new Date(result.payoutDate).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "--"}
                </p>
              </div>
            </div>
          </div>
        </Container>
      </div>
    );
  }

  if (result.valid && result.type === "phase_clearance") {
    return (
      <div className="py-20">
        <JsonLd data={breadcrumb} />
        <Container className="max-w-lg">
          <div className="panel relative overflow-hidden rounded-[var(--radius)] p-8 pt-10 text-center sm:p-10 sm:pt-12">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent-b text-background">
              <Award size={26} strokeWidth={2.25} />
            </span>
            <p className="mt-5 text-xs font-semibold uppercase tracking-[0.3em] text-success">Verified {result.phaseLabel}</p>
            <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{result.certId}</h1>

            <h2 className="mt-6 font-display text-xl font-bold text-foreground">{result.traderDisplayName}</h2>
            <p className="mt-2 text-sm text-muted">successfully cleared this evaluation phase, independently verifiable against FundedNest&apos; own server.</p>

            <div className="mx-auto mt-8 grid max-w-sm grid-cols-2 gap-5 border-t border-surface-border pt-6 text-left">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-2">Account Size</p>
                <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">{result.accountSize === undefined ? "—" : usd(result.accountSize)}</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-2">Profit Target</p>
                <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">{result.profitTargetPercent}%</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-2">Max Daily Loss</p>
                <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">{result.dailyLossPercent}%</p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wide text-muted-2">Date Cleared</p>
                <p className="mt-1 text-sm font-semibold text-foreground">
                  {result.clearedAt ? new Date(result.clearedAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "--"}
                </p>
              </div>
            </div>
          </div>
        </Container>
      </div>
    );
  }

  return (
    <div className="py-20">
      <JsonLd data={breadcrumb} />
      <Container className="max-w-xl">
        <Card className="text-center">
          {result.valid ? (
            <>
              <ShieldCheck size={40} className="mx-auto text-success" />
              <p className="mt-4 text-xs font-semibold uppercase tracking-[0.3em] text-success">Verified</p>
              <h1 className="mt-2 text-2xl font-bold text-foreground">Certificate {result.certId}</h1>
              <p className="mt-4 text-sm text-muted">
                Issued to <span className="font-semibold text-foreground">{result.traderDisplayName}</span>, a verified FundedNest funded
                trader.
              </p>
              <div className="mx-auto mt-6 grid max-w-sm grid-cols-2 gap-4 border-t border-surface-border pt-6 text-left">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-2">Program</p>
                  <p className="text-sm font-semibold text-foreground">{CHALLENGE_TYPE_LABELS[result.challengeType ?? ""] ?? result.challengeType}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-2">Account Size</p>
                  <p className="text-sm font-semibold text-foreground">{result.accountSize === undefined ? "—" : usd(result.accountSize)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-2">Profit Split</p>
                  <p className="text-sm font-semibold text-foreground">{result.profitSplit}%</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-muted-2">Issued</p>
                  <p className="text-sm font-semibold text-foreground">
                    {result.issuedAt ? new Date(result.issuedAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "--"}
                  </p>
                </div>
              </div>
            </>
          ) : (
            <>
              <ShieldX size={40} className="mx-auto text-danger" />
              <p className="mt-4 text-xs font-semibold uppercase tracking-[0.3em] text-danger">Not Verified</p>
              <h1 className="mt-2 text-2xl font-bold text-foreground">Certificate Not Found</h1>
              <p className="mt-4 text-sm text-muted">
                No FundedNest certificate matches the ID <span className="font-mono">{certId}</span>. Double-check the ID, or contact{" "}
                support if you believe this is an error.
              </p>
            </>
          )}
        </Card>
      </Container>
    </div>
  );
}
