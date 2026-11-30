import { Container, SectionHeading } from "@/components/ui/Container";
import { Card } from "@/components/ui/Card";
import { StatTile } from "@/components/ui/StatTile";
import { LinkButton } from "@/components/ui/Button";
import { PayoutCertificateCard } from "@/components/site/PayoutCertificateCard";
import { JsonLd } from "@/components/site/JsonLd";
import { breadcrumbJsonLd } from "@/lib/breadcrumbJsonLd";
import { fetchPublicPayouts, fetchPayoutCertificates } from "@/lib/payoutsData";
import { Wallet, TrendingUp, Users } from "lucide-react";
import { usd } from "@/lib/format";

export const metadata = {
  title: "Verified Payouts — FundedNest",
  description: "A live feed of recent payouts FundedNest has paid to funded traders, from our payment records.",
  alternates: { canonical: "/payouts" },
};

const BREADCRUMB_JSON_LD = breadcrumbJsonLd([{ name: "Payouts", path: "/payouts" }]);

export default async function PayoutsPage() {
  const [feed, certificates] = await Promise.all([fetchPublicPayouts(), fetchPayoutCertificates()]);
  const payouts = feed ?? [];

  const totalPaid = payouts.reduce((sum, p) => sum + p.amount, 0);
  const uniqueTraders = new Set(payouts.map((p) => p.initials)).size;

  return (
    <div className="py-20">
      <JsonLd data={BREADCRUMB_JSON_LD} />
      <Container>
        <SectionHeading
          level="h1"
          eyebrow="Proof, Not Promises"
          title="Recent Verified Payouts"
          subtitle="The latest 50 payouts, pulled from our payment records. Some older payouts were added to the record after the transfer."
        />

        <div className="mb-12 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatTile
            label="Paid Out, Latest 50"
            value={`$${totalPaid.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
            icon={<Wallet size={15} />}
          />
          <StatTile label="Payouts Recorded" value={payouts.length} icon={<TrendingUp size={15} />} />
          <StatTile label="Traders Paid" value={uniqueTraders} icon={<Users size={15} />} />
        </div>

        {feed === null ? (
          <Card className="mx-auto max-w-xl text-center">
            <h3 className="text-base font-semibold text-foreground">Payouts can&apos;t be loaded right now</h3>
            <p className="mt-2 text-sm text-muted">This is a problem on our side, not an empty record. Please try again shortly.</p>
          </Card>
        ) : payouts.length === 0 ? (
          <Card className="mx-auto max-w-xl text-center">
            <h3 className="text-base font-semibold text-foreground">No payouts recorded yet</h3>
            <p className="mt-2 text-sm text-muted">
              We&apos;re a new platform — this page will fill up with real, verified payouts as funded traders request and receive
              them. We&apos;d rather show you an honest zero than a fabricated number.
            </p>
            <LinkButton href="/pricing" className="mt-6">
              Start a Challenge
            </LinkButton>
          </Card>
        ) : (
          <>
            {/* Below `sm`: a scannable list instead of a 5-column table nobody
                should have to scroll sideways through just to see proof of a
                payout - the whole point of this section is quick trust, not
                column comparison. */}
            <div className="divide-y divide-surface-border rounded-[var(--radius)] border border-surface-border sm:hidden">
              {payouts.map((p, i) => (
                <div key={i} className="flex items-center justify-between px-5 py-3.5">
                  <div>
                    <p className="font-medium text-foreground">{p.initials}</p>
                    <p className="mt-0.5 text-xs text-muted-2">
                      {p.country ?? "—"} · {usd(p.accountSize)} · {new Date(p.paidAt).toLocaleDateString()}
                    </p>
                  </div>
                  <p className="shrink-0 pl-4 font-semibold text-success">{usd(p.amount)}</p>
                </div>
              ))}
            </div>

            <div className="hidden overflow-x-auto rounded-[var(--radius)] border border-surface-border sm:block">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-surface-border bg-surface-2 text-left text-xs uppercase tracking-wide text-muted-2">
                    <th className="px-5 py-4 font-semibold">Trader</th>
                    <th className="px-5 py-4 font-semibold">Country</th>
                    <th className="px-5 py-4 font-semibold">Account Size</th>
                    <th className="px-5 py-4 font-semibold">Payout</th>
                    <th className="px-5 py-4 font-semibold">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {payouts.map((p, i) => (
                    <tr key={i} className={i % 2 === 0 ? "bg-surface" : "bg-surface/40"}>
                      <td className="px-5 py-3.5 font-medium text-foreground">{p.initials}</td>
                      <td className="px-5 py-3.5 text-muted">{p.country ?? "—"}</td>
                      <td className="px-5 py-3.5 text-muted">{usd(p.accountSize)}</td>
                      <td className="px-5 py-3.5 font-semibold text-success">{usd(p.amount)}</td>
                      <td className="px-5 py-3.5 text-muted">{new Date(p.paidAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {certificates.length > 0 && (
          <div className="mt-20">
            <SectionHeading
              eyebrow="Scan To Verify"
              title="Payout Certificates"
              subtitle="Individually issued for specific payouts, with a scannable QR code that checks live against our own server — not a screenshot anyone could fake."
            />

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {certificates.map((c) => (
                <PayoutCertificateCard key={c.certId} cert={c} />
              ))}
            </div>
          </div>
        )}
      </Container>
    </div>
  );
}
