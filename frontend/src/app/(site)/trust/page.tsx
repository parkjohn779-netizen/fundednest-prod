import Link from "next/link";
import { Container, SectionHeading } from "@/components/ui/Container";
import { Card } from "@/components/ui/Card";
import { LinkButton } from "@/components/ui/Button";
import { JsonLd } from "@/components/site/JsonLd";
import { breadcrumbJsonLd } from "@/lib/breadcrumbJsonLd";
import { ShieldCheck, Lock, Radio, TrendingDown, Award, Webhook, AlertTriangle } from "lucide-react";

export const metadata = {
  title: "Trust & Security — FundedNest",
  description: "The real, checkable practices behind FundedNest: two-factor auth, real-time market data, negative-balance protection, and publicly verifiable certificates.",
  alternates: { canonical: "/trust" },
};

const BREADCRUMB_JSON_LD = breadcrumbJsonLd([{ name: "Trust & Security", path: "/trust" }]);

const PRACTICES = [
  {
    icon: <Radio size={20} />,
    title: "Real-time market data, always",
    body: "Every quote on your chart and every order fill comes from the same live feed. If a data provider ever goes fully dark, trading halts rather than silently failing over to simulated pricing.",
  },
  {
    icon: <Lock size={20} />,
    title: "Two-factor authentication",
    body: "Enable TOTP-based 2FA on your account from Profile settings. Every session change and device login is logged.",
  },
  {
    icon: <TrendingDown size={20} />,
    title: "Negative-balance protection",
    body: "An account's balance is floored at zero — a fast market move can never leave you owing more than you funded the account with.",
  },
  {
    icon: <Award size={20} />,
    title: "Publicly verifiable certificates",
    body: "Every funded-trader certificate has a unique ID checkable at /verify by anyone, at any time, against our server directly — not a client-rendered image that could be edited.",
  },
  {
    icon: <Webhook size={20} />,
    title: "Signed, validated webhooks",
    body: "Trade-event webhooks for API traders are HMAC-signed so you can verify authenticity, and every outbound webhook URL is checked against private/internal address ranges before it's ever saved.",
  },
  {
    icon: <ShieldCheck size={20} />,
    title: "Published rule limits, enforced in code",
    body: "Daily loss and total loss limits are the exact numbers shown on the Challenges page before you pay — evaluated by the same rule engine on every price tick, not a discretionary call after the fact.",
  },
];

export default function TrustPage() {
  return (
    <div className="py-20">
      <JsonLd data={BREADCRUMB_JSON_LD} />
      <Container className="max-w-3xl">
        <SectionHeading level="h1" eyebrow="Trust" title="Trust & Security" center={false} />
        <p className="mt-4 text-sm leading-relaxed text-muted">
          Trust in a trading platform shouldn&apos;t require taking anything on faith. Below is what&apos;s actually built, in
          plain terms — no marketing language, just what the system does and how you can check it yourself.
        </p>
      </Container>

      <Container className="mt-16 max-w-3xl">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {PRACTICES.map((item) => (
            <Card key={item.title}>
              <div className="flex h-10 w-10 items-center justify-center rounded-[var(--radius)] bg-accent-a/10 text-accent-a">{item.icon}</div>
              <h3 className="mt-4 text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="mt-2 text-sm text-muted">{item.body}</p>
            </Card>
          ))}
        </div>
      </Container>

      <Container className="mt-16 max-w-3xl">
        <Card className="border-warning/30 bg-warning/5">
          <div className="flex items-start gap-3">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" />
            <div>
              <p className="text-sm font-semibold text-foreground">Simulated trading &amp; risk disclosure</p>
              <p className="mt-1 text-sm text-muted">
                Every FundedNest account trades in a simulated environment on the same live pricing described
                above — no order is routed to a live broker or exchange. FundedNest does not act as a broker,
                custodian, or financial intermediary, and nothing here is investment advice or a solicitation to
                trade any financial instrument. Program fees are service fees, not deposits or investments, and
                trading involves substantial risk of loss.
              </p>
              <Link href="/risk-disclosure" className="mt-2 inline-block text-sm font-medium text-accent-a hover:underline">
                Read the full Risk Disclosure →
              </Link>
            </div>
          </div>
        </Card>
      </Container>


      <Container className="mt-16 max-w-3xl text-center">
        <LinkButton href="/faq" size="lg" variant="secondary">
          Read the FAQ
        </LinkButton>
      </Container>
    </div>
  );
}
